import type { IncomingMessage, RequestListener, ServerResponse } from "http";
import { Agent } from "../../agent/Agent";
import {
  type Context,
  getContext,
  runWithContext,
  updateContext,
} from "../../agent/Context";
import { escapeHTML } from "../../helpers/escapeHTML";
import { isPackageInstalled } from "../../helpers/isPackageInstalled";
import { shouldBlockRequest } from "../../middleware/shouldBlockRequest";
import { blockIPsAndBots } from "./blockIPsAndBots";
import { contextFromRequest } from "./contextFromRequest";
import { readBodyStream } from "./readBodyStream";
import { shouldDiscoverRoute } from "./shouldDiscoverRoute";
import {
  hasInflightCapacity,
  shouldTrySidequest,
  trySidequest,
} from "./trySidequest";

export function createRequestListener(
  listener: Function,
  module: string,
  agent: Agent
): RequestListener {
  const isMicroInstalled = isPackageInstalled("micro");

  return async function requestListener(req, res) {
    // Parse body only if next or micro is installed
    // We can only read the body stream once
    // This is tricky, see replaceRequestBody(...)
    // e.g. Hono uses web requests and web streams
    // (uses Readable.toWeb(req) to convert to a web stream)
    const readBodyAndRateLimit =
      "NEXT_DEPLOYMENT_ID" in process.env || isMicroInstalled;

    if (!readBodyAndRateLimit) {
      return callListenerWithContext(
        listener,
        req,
        res,
        module,
        agent,
        "",
        readBodyAndRateLimit
      );
    }

    const result = await readBodyStream(req, res, agent);

    if (!result.success) {
      return;
    }

    return callListenerWithContext(
      listener,
      req,
      res,
      module,
      agent,
      result.body,
      readBodyAndRateLimit
    );
  };
}

// Use symbol to avoid conflicts with other properties
const countedRequest = Symbol("__zen_request_counted__");
const triedSidequest = Symbol("__zen_tried_sidequest__");

function callListenerWithContext(
  listener: Function,
  req: IncomingMessage & {
    [countedRequest]?: boolean;
    [triedSidequest]?: boolean;
  },
  res: ServerResponse,
  module: string,
  agent: Agent,
  body: unknown,
  shouldRateLimit: boolean
) {
  const context = contextFromRequest(req, body, module);

  return runWithContext(context, () => {
    const context = getContext();

    if (context) {
      res.on("finish", () => {
        // Don't use `getContext()` in this callback
        // The context won't be available when using http2
        // We want the latest context (`runWithContext` updates context if there is already one)
        // Since context is an object, the reference will point to the latest one
        onFinishRequestHandler(req, res, agent, context);
      });
    }

    if (blockIPsAndBots(res, agent)) {
      if (context) {
        // To prevent attack wave detection from checking this request
        updateContext(context, "blockedDueToIPOrBot", true);
      }

      // The return is necessary to prevent the listener from being called
      return;
    }

    // Rate limiting normally happens in our framework specific middleware (e.g. express)
    // For certain frameworks, e.g. next.js, we need to do this here so that it works out of the box
    if (shouldRateLimit && applyRateLimiting(res)) {
      return;
    }

    const sidequest = agent.getSidequest();
    if (!sidequest) {
      return listener(req, res);
    }

    if (
      !context ||
      req[triedSidequest] ||
      !shouldTrySidequest(sidequest, context)
    ) {
      return listener(req, res);
    }

    // Nested request listeners (e.g. socket.io) would try Sidequest again
    req[triedSidequest] = true;

    if (!hasInflightCapacity(sidequest)) {
      return listener(req, res);
    }

    return trySidequest({
      req,
      res,
      agent,
      context,
      sidequest,
    }).then((result) => {
      if (result.type === "handled") {
        // Decoys aren't app traffic, keep them out of stats and attack wave detection
        req[countedRequest] = true;
        return;
      }

      return listener(req, res);
    });
  });
}

function applyRateLimiting(res: ServerResponse): boolean {
  const result = shouldBlockRequest();

  // We don't support blocked users here because the user's code hasn't been called yet
  if (result.block && result.type === "ratelimited") {
    let message = "You are rate limited by Zen.";
    if (result.trigger === "ip" && result.ip) {
      message += ` (Your IP: ${escapeHTML(result.ip)})`;
    }
    res.writeHead(429, {
      "Content-Type": "text/plain",
      "Retry-After": result.retryAfterSeconds.toString(),
    });
    res.end(message);
    return true;
  }

  return false;
}

function onFinishRequestHandler(
  req: IncomingMessage & { [countedRequest]?: boolean },
  res: ServerResponse,
  agent: Agent,
  context: Context
) {
  if (req[countedRequest]) {
    // The request has already been counted
    // This might happen if the server has multiple listeners
    return;
  }

  // Mark the request as counted
  req[countedRequest] = true;

  if (agent.getConfig().isBypassedRequest(context)) {
    return;
  }

  if (context.error && res.statusCode >= 500) {
    agent.onErrorSignal(context.error.value, context);
  }

  if (context.route && context.method) {
    const shouldDiscover = shouldDiscoverRoute({
      statusCode: res.statusCode,
      route: context.route,
      method: context.method,
      forceProtectionOff: agent.getConfig().isForceProtectionOffRoute(context),
      redirectLocation: getLocationHeader(res),
      host: req.headers.host,
      isBehindTrustedProxy: context.isBehindTrustedProxy,
    });

    if (shouldDiscover) {
      agent.onRouteExecute(context);
    }

    if (shouldDiscover || context.rateLimitedEndpoint) {
      if (!agent.getConfig().isExcludedFromRequestCount(context.route)) {
        agent.getInspectionStatistics().onRequest();
      }
    }

    if (context.rateLimitedEndpoint) {
      agent.getInspectionStatistics().onRateLimitedRequest();
      agent.onRouteRateLimited(context.rateLimitedEndpoint);
    }

    if (
      context.remoteAddress &&
      !context.blockedDueToIPOrBot &&
      agent.getAttackWaveDetector().check(context, res.statusCode)
    ) {
      agent.onDetectedAttackWave({
        request: context,
      });
      agent.getInspectionStatistics().onAttackWaveDetected();
    }
  }
}

function getLocationHeader(res: ServerResponse): string | undefined {
  if (res.statusCode < 300 || res.statusCode > 399) {
    return undefined;
  }

  const header = res.getHeader("location");
  if (header !== undefined) {
    return header.toString();
  }

  // Headers passed directly to res.writeHead(status, headers) are not available via res.getHeader(...)
  const rawHeaders = (res as { _header?: unknown })._header;
  if (typeof rawHeaders !== "string") {
    return undefined;
  }

  for (const line of rawHeaders.split("\r\n")) {
    if (line.toLowerCase().startsWith("location:")) {
      return line.slice("location:".length).trim();
    }
  }

  return undefined;
}
