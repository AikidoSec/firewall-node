import { validateHeaderName, validateHeaderValue } from "node:http";
import { createSafeObject } from "../../helpers/createSafeObject";
import { isPlainObject } from "../../helpers/isPlainObject";
import type {
  SidequestDecoy,
  SidequestForm,
  SidequestResponse,
} from "./SidequestAPI";

function parseHeaders(headers: unknown): Record<string, string> | undefined {
  const safeHeaders: Record<string, string> = createSafeObject({});
  if (headers === undefined || headers === null) {
    return safeHeaders;
  }
  if (!isPlainObject(headers)) {
    return undefined;
  }

  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== "string") {
      return undefined;
    }

    try {
      validateHeaderName(name);
      validateHeaderValue(name, value);
    } catch {
      return undefined;
    }

    safeHeaders[name] = value;
  }
  return safeHeaders;
}

function parseDecoy(data: Record<string, unknown>): SidequestDecoy | undefined {
  const { status, bodyBase64 } = data;

  if (typeof status !== "number" || !Number.isInteger(status)) {
    return undefined;
  }
  if (status < 200 || status > 599) {
    return undefined;
  }

  if (
    bodyBase64 !== undefined &&
    bodyBase64 !== null &&
    typeof bodyBase64 !== "string"
  ) {
    return undefined;
  }

  const hasBody = typeof bodyBase64 === "string" && bodyBase64.length > 0;
  if (hasBody && (status === 204 || status === 205 || status === 304)) {
    return undefined;
  }

  const headers = parseHeaders(data.headers);
  if (!headers) {
    return undefined;
  }

  return {
    kind: "decoy",
    status,
    headers,
    bodyBase64: hasBody ? bodyBase64 : undefined,
  };
}

function parseForm(data: Record<string, unknown>): SidequestForm | undefined {
  const { continuationId, challengeHash, bodyFields } = data;

  if (typeof continuationId !== "string" || continuationId.length === 0) {
    return undefined;
  }
  if (
    typeof challengeHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(challengeHash)
  ) {
    return undefined;
  }
  if (
    !Array.isArray(bodyFields) ||
    !bodyFields.every((field) => typeof field === "string")
  ) {
    return undefined;
  }

  return { kind: "form", continuationId, challengeHash, bodyFields };
}

export function parseSidequestResponse(
  data: unknown
): SidequestResponse | undefined {
  if (!isPlainObject(data)) {
    return undefined;
  }

  if (data.kind === "decoy") {
    return parseDecoy(data);
  }

  if (data.kind === "form") {
    return parseForm(data);
  }

  return undefined;
}
