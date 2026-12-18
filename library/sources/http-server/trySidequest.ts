import type { IncomingMessage, ServerResponse } from "http";
import { Readable } from "node:stream";
import type { Agent } from "../../agent/Agent";
import type { Context } from "../../agent/Context";
import type { Sidequest } from "../../agent/sidequest/Sidequest";
import type { Decoy } from "../../agent/sidequest/SidequestAPI";
import { getRawURLPath } from "../../helpers/getRawURLPath";
import { Deadline } from "../../agent/sidequest/Deadline";
import { extractFormFields, type FormBodyType } from "./extractFormFields";
import { replaceRequestBody } from "./replaceRequestBody";

const FRAMING_HEADERS = new Set([
  "content-length",
  "transfer-encoding",
  "trailer",
]);

function getRawPath(url: string | undefined): string | undefined {
  if (!url) {
    return undefined;
  }

  const path = getRawURLPath(url);
  return path.startsWith("/") ? path : undefined;
}

let inflightRequests = 0;

export type SidequestResult = { type: "handled" } | { type: "not-handled" };

const handled: SidequestResult = { type: "handled" };
const notHandled: SidequestResult = { type: "not-handled" };

function getFormBodyType(
  contentType: string | undefined
): FormBodyType | undefined {
  const mediaType = contentType?.split(";")[0].trim().toLowerCase();

  switch (mediaType) {
    case "application/x-www-form-urlencoded":
      return "urlencoded";
    case "application/json":
      return "json";
    default:
      return undefined;
  }
}

async function readFormBody(
  req: IncomingMessage,
  limit: number
): Promise<{ body: Buffer; bodyType: FormBodyType } | undefined> {
  if (req.headers["content-encoding"] !== undefined) {
    return undefined;
  }

  const bodyType = getFormBodyType(req.headers["content-type"]);
  if (!bodyType) {
    return undefined;
  }

  // Browsers send Content-Length for forms, and Node stops the body there
  const length = Number(req.headers["content-length"]);
  if (!Number.isInteger(length) || length > limit) {
    return undefined;
  }

  const chunks: Buffer[] = [];
  try {
    for await (const chunk of req) {
      chunks.push(chunk);
    }
  } catch {
    return undefined;
  }

  const body = Buffer.concat(chunks);
  // We consumed the stream, give the app a fresh one in case we don't serve a decoy
  const stream = new Readable({ read() {} });
  stream.push(body);
  stream.push(null);
  replaceRequestBody(req, stream);
  return { body, bodyType };
}

function sendDecoy(
  req: IncomingMessage,
  res: ServerResponse,
  decoy: Decoy,
  deadline: Deadline
): SidequestResult {
  if (deadline.hasPassed()) {
    return notHandled;
  }

  if (res.headersSent || res.writableEnded) {
    return notHandled;
  }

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
    return handled;
  }

  res.setHeader("Content-Length", body.length);
  res.end(body);
  return handled;
}

type EligibleContextForSidequest = Context & { remoteAddress: string };

export function shouldTrySidequest(
  sidequest: Sidequest,
  context: Context
): context is EligibleContextForSidequest {
  return (
    !!context.remoteAddress && sidequest.isSidequestIP(context.remoteAddress)
  );
}

type IncomingRequest = {
  req: IncomingMessage;
  res: ServerResponse;
  agent: Agent;
  context: EligibleContextForSidequest;
  sidequest: Sidequest;
};

export function hasInflightCapacity(sidequest: Sidequest): boolean {
  return inflightRequests < sidequest.getSettings().maxInflightRequests;
}

export async function trySidequest(
  request: IncomingRequest
): Promise<SidequestResult> {
  inflightRequests++;
  try {
    return await serveDecoy(request);
  } catch {
    return notHandled;
  } finally {
    inflightRequests--;
  }
}

async function serveDecoy({
  req,
  res,
  agent,
  context,
  sidequest,
}: IncomingRequest): Promise<SidequestResult> {
  const method = req.method;
  if (!method) {
    return notHandled;
  }

  if (res.headersSent) {
    return notHandled;
  }

  const config = agent.getConfig();
  if (
    config.isBypassedRequest(context) ||
    config.isForceProtectionOffRoute(context)
  ) {
    return notHandled;
  }

  const path = getRawPath(req.url);
  if (!path) {
    return notHandled;
  }

  const settings = sidequest.getSettings();
  const deadline = new Deadline(settings.responseTimeoutMs);

  const action = await sidequest.getDecoy(
    {
      ipAddress: context.remoteAddress,
      userId: context.user?.id,
      method,
      path,
    },
    deadline.remainingMs()
  );
  if (!action) {
    return notHandled;
  }

  if (action.kind === "decoy") {
    return sendDecoy(req, res, action, deadline);
  }

  if (action.kind === "form") {
    if (deadline.hasPassed()) {
      return notHandled;
    }

    const formBody = await readFormBody(req, settings.maxBodySizeBytes);
    if (!formBody) {
      return notHandled;
    }

    const bodyFields = extractFormFields({
      body: formBody.body,
      bodyType: formBody.bodyType,
      allowedFields: action.bodyFields,
    });
    if (!bodyFields || deadline.hasPassed()) {
      return notHandled;
    }

    const nextAction = await sidequest.submitForm(
      {
        ipAddress: context.remoteAddress,
        continuationId: action.continuationId,
        bodyFields,
      },
      deadline.remainingMs()
    );
    if (!nextAction) {
      return notHandled;
    }

    if (nextAction.kind === "decoy") {
      return sendDecoy(req, res, nextAction, deadline);
    }
  }

  return notHandled;
}
