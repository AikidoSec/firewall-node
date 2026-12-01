import { createHash, timingSafeEqual } from "node:crypto";
import { createSafeObject } from "../../helpers/createSafeObject";

function parseJSONFields(body: string): Record<string, string> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }

  const fields: Record<string, string> = createSafeObject({});
  for (const [name, value] of Object.entries(parsed)) {
    if (typeof value === "string") {
      fields[name] = value;
    }
  }

  return fields;
}

function parseURLEncodedFields(
  body: string
): Record<string, string> | undefined {
  const fields: Record<string, string> = createSafeObject({});

  for (const [name, value] of new URLSearchParams(body)) {
    if (name in fields) {
      return undefined;
    }
    fields[name] = value;
  }

  return fields;
}

function isChallengeValid(challenge: string, expectedHash: string): boolean {
  if (challenge.length === 0) {
    return false;
  }

  const actual = createHash("sha256").update(challenge).digest();
  const expected = Buffer.from(expectedHash, "hex");

  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

export function extractSidequestFields({
  body,
  contentType,
  maxBodySizeBytes,
  challengeHash,
  allowedFields,
}: {
  body: Buffer;
  contentType: string | undefined;
  maxBodySizeBytes: number;
  challengeHash: string;
  allowedFields: string[];
}): Record<string, string> | undefined {
  if (body.length === 0 || body.length > maxBodySizeBytes || !contentType) {
    return undefined;
  }

  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  const text = body.toString("utf-8");

  let fields: Record<string, string> | undefined;
  if (mediaType === "application/json") {
    fields = parseJSONFields(text);
  } else if (mediaType === "application/x-www-form-urlencoded") {
    fields = parseURLEncodedFields(text);
  }

  if (!fields) {
    return undefined;
  }

  const challenge = fields.challenge;
  if (
    typeof challenge !== "string" ||
    !isChallengeValid(challenge, challengeHash)
  ) {
    return undefined;
  }

  const allowed: Record<string, string> = createSafeObject({});
  for (const name of allowedFields) {
    if (name !== "challenge" && typeof fields[name] === "string") {
      allowed[name] = fields[name];
    }
  }

  return allowed;
}
