import type { IncomingMessage, ServerResponse } from "http";
import { PassThrough } from "stream";
import type { Agent } from "../../agent/Agent";
import type { Context } from "../../agent/Context";
import type {
  Sidequest,
  SidequestSettings,
} from "../../agent/sidequest/Sidequest";
import type { SidequestDecoy } from "../../agent/sidequest/SidequestAPI";
import { extractSidequestFields } from "./extractSidequestFields";
import { replaceRequestBody } from "./replaceRequestBody";

const SKIPPED_HEADERS = [
  "upgrade",
  "range",
  "if-range",
  "if-match",
  "if-none-match",
  "if-modified-since",
  "if-unmodified-since",
];

const FRAMING_HEADERS = new Set([
  "content-length",
  "transfer-encoding",
  "trailer",
]);

type Method = "GET" | "HEAD" | "POST";

function isSupportedMethod(method: string | undefined): method is Method {
  return method === "GET" || method === "HEAD" || method === "POST";
}

function getRawPath(url: string | undefined): string | undefined {
  if (!url || !url.startsWith("/")) {
    return undefined;
  }

  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

function readRequestBody(
  req: IncomingMessage,
  limit: number,
  timeoutInMS: number
): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    // Take a reference before replaceRequestBody overrides it
    const pipe = req.pipe.bind(req);

    function finish(complete: boolean) {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
      req.pause();

      const stream = new PassThrough();
      for (const chunk of chunks) {
        stream.write(chunk);
      }

      if (complete) {
        stream.end();
      } else {
        pipe(stream);
      }
      replaceRequestBody(req, stream);

      resolve(complete ? Buffer.concat(chunks) : undefined);
    }

    function onData(chunk: Buffer | string) {
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      chunks.push(buffer);
      size += buffer.length;
      if (size > limit) {
        finish(false);
      }
    }

    function onEnd() {
      finish(true);
    }

    function onError() {
      finish(false);
    }

    const timer = setTimeout(() => finish(false), timeoutInMS);
    timer.unref();

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

function sendDecoy(
  req: IncomingMessage,
  res: ServerResponse,
  decoy: SidequestDecoy
) {
  res.statusCode = decoy.status;
  for (const [name, value] of Object.entries(decoy.headers)) {
    if (!FRAMING_HEADERS.has(name.toLowerCase())) {
      res.setHeader(name, value);
    }
  }
  res.setHeader("Cache-Control", "no-store");

  const body = decoy.bodyBase64
    ? Buffer.from(decoy.bodyBase64, "base64")
    : undefined;

  if (req.method === "HEAD" || !body) {
    res.end();
    return;
  }

  res.setHeader("Content-Length", body.length);
  res.end(body);
}

export async function trySidequest({
  req,
  res,
  agent,
  context,
  sidequest,
  ip,
  settings,
  bodyText,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  agent: Agent;
  context: Context;
  sidequest: Sidequest;
  ip: string;
  settings: SidequestSettings;
  bodyText: string | undefined;
}): Promise<boolean> {
  const method = req.method;
  if (!isSupportedMethod(method)) {
    return false;
  }

  const config = agent.getConfig();
  if (
    res.headersSent ||
    config.isBypassedRequest(context) ||
    config.isForceProtectionOffRoute(context) ||
    SKIPPED_HEADERS.some((name) => req.headers[name] !== undefined)
  ) {
    return false;
  }

  const path = getRawPath(req.url);
  if (!path) {
    return false;
  }

  const deadline = performance.now() + settings.responseTimeoutMs;
  const remaining = () => Math.floor(deadline - performance.now());

  let result = await sidequest.lookup(
    { ipAddress: ip, userId: context.user?.id, method, path },
    remaining()
  );

  if (result?.kind === "form") {
    if (method !== "POST" || req.headers["content-encoding"] !== undefined) {
      return false;
    }

    const contentType = req.headers["content-type"]
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    const contentLength = Number(req.headers["content-length"]);
    const timeoutInMS = remaining();
    if (
      contentType !== "application/x-www-form-urlencoded" ||
      contentLength > settings.maxBodySizeBytes ||
      timeoutInMS <= 0
    ) {
      return false;
    }

    const form = result;
    const body =
      bodyText !== undefined
        ? Buffer.from(bodyText)
        : await readRequestBody(req, settings.maxBodySizeBytes, timeoutInMS);
    if (!body || body.length > settings.maxBodySizeBytes) {
      return false;
    }

    const fields = extractSidequestFields({
      body,
      challengeHash: form.challengeHash,
      allowedFields: form.bodyFields,
    });
    if (!fields || remaining() <= 0) {
      return false;
    }

    result = await sidequest.submit(
      {
        ipAddress: ip,
        continuationId: form.continuationId,
        bodyFields: fields,
      },
      remaining()
    );
  }

  if (!result || result.kind !== "decoy" || remaining() <= 0) {
    return false;
  }

  if (res.headersSent || res.writableEnded) {
    return false;
  }

  sendDecoy(req, res, result);

  return true;
}
