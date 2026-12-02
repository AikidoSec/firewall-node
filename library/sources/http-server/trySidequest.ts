import type { IncomingMessage, ServerResponse } from "http";
import { Readable } from "node:stream";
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

async function readRequestBody(
  req: IncomingMessage,
  limit: number,
  timeoutInMS: number
): Promise<Buffer | undefined> {
  if (
    !req.readable ||
    req.readableEncoding ||
    req.readableFlowing ||
    req.listenerCount("data") > 0 ||
    req.listenerCount("readable") > 0
  ) {
    return undefined;
  }

  const chunks: Buffer[] = [];
  let size = 0;
  const complete = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(onIncomplete, timeoutInMS);
    timer.unref();

    function finish(complete: boolean) {
      clearTimeout(timer);
      req.off("readable", onReadable);
      req.off("end", onEnd);
      req.off("error", onIncomplete);
      req.off("close", onIncomplete);

      // Restore the consumed prefix before the unread bytes on the live stream.
      if (!complete && size > 0 && !req.destroyed) {
        req.unshift(Buffer.concat(chunks, size));
      }
      resolve(complete);
    }

    function onReadable() {
      if (size + req.readableLength > limit) {
        finish(false);
        return;
      }
      const chunk: Buffer | null = req.read();
      if (chunk !== null) {
        chunks.push(chunk);
        size += chunk.length;
      }
    }

    function onEnd() {
      finish(true);
    }

    function onIncomplete() {
      finish(false);
    }

    req.on("readable", onReadable);
    req.on("end", onEnd);
    req.on("error", onIncomplete);
    req.on("close", onIncomplete);
  });
  if (!complete) {
    return undefined;
  }

  const body = Buffer.concat(chunks, size);
  const stream = new Readable({ read() {} });
  stream.push(body);
  stream.push(null);
  replaceRequestBody(req, stream);
  return body;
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
}: {
  req: IncomingMessage;
  res: ServerResponse;
  agent: Agent;
  context: Context;
  sidequest: Sidequest;
  ip: string;
  settings: SidequestSettings;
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
    const body = await readRequestBody(
      req,
      settings.maxBodySizeBytes,
      timeoutInMS
    );
    if (!body) {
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
