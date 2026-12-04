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
import { trySidequest } from "./trySidequest";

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
const sidequestChecked = Symbol("__zen_sidequest_checked__");
let inflightSidequestRequests = 0;

function callListenerWithContext(
  listener: Function,
  req: IncomingMessage & {
    [countedRequest]?: boolean;
    [sidequestChecked]?: boolean;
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

    if (context && context.remoteAddress && !req[sidequestChecked]) {
      const sidequest = agent.getSidequest();
      const ip = context.remoteAddress;
      const settings = sidequest?.getSettingsForIP(ip);

      if (sidequest && settings) {
        // Nested request listeners (e.g. socket.io) would look up the request again
        req[sidequestChecked] = true;

        if (inflightSidequestRequests >= settings.maxInflightRequests) {
          return listener(req, res);
        }

        inflightSidequestRequests++;
        return trySidequest({
          req,
          res,
          agent,
          context,
          sidequest,
          ip,
          settings,
        })
          .finally(() => {
            inflightSidequestRequests--;
          })
          .catch(() => false)
          .then((handled) => {
            if (handled) {
              req[countedRequest] = true;
              return;
            }

            return listener(req, res);
          });
      }
    }

    return listener(req, res);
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

  if (context.route && context.method) {
    const shouldDiscover = shouldDiscoverRoute({
      statusCode: res.statusCode,
      route: context.route,
      method: context.method,
      forceProtectionOff: agent.getConfig().isForceProtectionOffRoute(context),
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
