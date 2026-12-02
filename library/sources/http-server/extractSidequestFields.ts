import { createHash, timingSafeEqual } from "node:crypto";
import { createSafeObject } from "../../helpers/createSafeObject";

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
  challengeHash,
  allowedFields,
}: {
  body: Buffer;
  challengeHash: string;
  allowedFields: string[];
}): Record<string, string> | undefined {
  const fields = parseURLEncodedFields(body.toString("utf-8"));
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
