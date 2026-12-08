import { createSafeObject } from "../../helpers/createSafeObject";
import { isPlainObject } from "../../helpers/isPlainObject";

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

// Max length of a single field value sent to the backend (JSON only)
export const MAX_JSON_STRING_LENGTH = 1024;

export type FormFieldValue = string | boolean | number;

function parseJSONFields(
  body: string,
  allowedFields: string[]
): Record<string, FormFieldValue> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }

  if (!isPlainObject(parsed)) {
    return undefined;
  }

  const fields: Record<string, FormFieldValue> = createSafeObject({});
  for (const name of allowedFields) {
    if (!Object.prototype.hasOwnProperty.call(parsed, name)) {
      continue;
    }
    const value = parsed[name];
    if (typeof value === "string") {
      if (value.length > MAX_JSON_STRING_LENGTH) {
        return undefined;
      }
      fields[name] = value;
    } else if (typeof value === "boolean") {
      fields[name] = value;
    } else if (typeof value === "number") {
      // Omit non-finite numbers and integers outside the safe integer range
      const isFiniteValue = Number.isFinite(value);
      const isSafeInteger =
        !Number.isInteger(value) || Number.isSafeInteger(value);
      if (isFiniteValue && isSafeInteger) {
        fields[name] = value;
      }
    }
  }

  return fields;
}

export type FormBodyType = "urlencoded" | "json";

export function extractFormFields({
  body,
  bodyType = "urlencoded",
  allowedFields,
}: {
  body: Buffer;
  bodyType?: FormBodyType;
  allowedFields: string[];
}): Record<string, FormFieldValue> | undefined {
  const text = body.toString("utf-8");
  if (bodyType === "json") {
    return parseJSONFields(text, allowedFields);
  }

  const fields = parseURLEncodedFields(text);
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
