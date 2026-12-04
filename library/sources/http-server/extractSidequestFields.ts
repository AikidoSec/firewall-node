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

export function extractSidequestFields({
  body,
  allowedFields,
}: {
  body: Buffer;
  allowedFields: string[];
}): Record<string, string> | undefined {
  const fields = parseURLEncodedFields(body.toString("utf-8"));
  if (!fields) {
    return undefined;
  }

  const allowed: Record<string, string> = createSafeObject({});
  for (const name of allowedFields) {
    if (typeof fields[name] === "string") {
      allowed[name] = fields[name];
    }
  }

  return allowed;
}
