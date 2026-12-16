import { buildPathToPayload, type PathPart } from "../helpers/attackPath";
import { createSafeObject } from "../helpers/createSafeObject";
import { limitLengthMetadata } from "../helpers/limitLengthMetadata";
import type { DetectedAttack } from "./api/Event";

export type DataRedactionConfig = {
  fieldNames: {
    contains: string[];
    exact: string[];
  };
};

const REDACTED = "[redacted]";

export function isDataRedactionConfig(
  config: unknown
): config is DataRedactionConfig {
  if (
    typeof config !== "object" ||
    config === null ||
    !("fieldNames" in config) ||
    !Object.prototype.hasOwnProperty.call(config, "fieldNames")
  ) {
    return false;
  }

  const { fieldNames } = config;
  if (
    typeof fieldNames !== "object" ||
    fieldNames === null ||
    !("contains" in fieldNames) ||
    !("exact" in fieldNames) ||
    !Object.prototype.hasOwnProperty.call(fieldNames, "contains") ||
    !Object.prototype.hasOwnProperty.call(fieldNames, "exact")
  ) {
    return false;
  }

  for (const rules of [fieldNames.contains, fieldNames.exact]) {
    if (!Array.isArray(rules)) {
      return false;
    }

    if (!rules.every((rule) => typeof rule === "string" && rule.length > 0)) {
      return false;
    }
  }

  return true;
}

const operationMetadataKeys = [
  "sql",
  "filter",
  "db",
  "collection",
  "code",
  "command",
  "filename",
  "hostname",
  "port",
  "privateIP",
];

function maskOperationMetadata(
  metadata: Record<string, string>
): Record<string, string> {
  const masked = createSafeObject(metadata);
  for (const key of operationMetadataKeys) {
    if (key in masked) {
      masked[key] = REDACTED;
    }
  }
  return masked;
}

function maskAttackDetails(
  config: DataRedactionConfig,
  {
    path,
    metadata,
  }: {
    path: readonly PathPart[] | undefined;
    metadata: Record<string, string>;
  }
): { metadata: Record<string, string>; payload: string } | undefined {
  if (!path?.length) {
    return undefined;
  }

  const { fieldNames } = config;
  const hasRules =
    fieldNames.contains.length > 0 || fieldNames.exact.length > 0;
  if (!hasRules) {
    return undefined;
  }

  const contains = fieldNames.contains.map((rule) => rule.toLowerCase());
  const exact = fieldNames.exact.map((rule) => rule.toLowerCase());
  const shouldMask = path.some((part) => {
    // Skip non-field parts, e.g. [0] and <jwt> in .items.[0].session<jwt>.value.
    if (part.type !== "object") {
      return false;
    }

    const name = part.key.toLowerCase();
    if (exact.includes(name)) {
      return true;
    }

    return contains.some((rule) => name.includes(rule));
  });

  if (!shouldMask) {
    return undefined;
  }

  return { metadata: maskOperationMetadata(metadata), payload: REDACTED };
}

export function redactAttackEvent(
  config: DataRedactionConfig,
  event: Omit<DetectedAttack, "attack"> & {
    attack: Omit<DetectedAttack["attack"], "path" | "payload"> & {
      path: readonly PathPart[] | undefined;
      payload: unknown;
    };
  }
): DetectedAttack {
  const { path, metadata, payload } = event.attack;
  const masked = maskAttackDetails(config, { path, metadata });
  const reportedPath = path ? buildPathToPayload(path) : "";

  if (!masked) {
    const attack = createSafeObject(event.attack, {
      path: reportedPath,
      metadata: limitLengthMetadata(createSafeObject(metadata), 4096),
      payload: serializePayload(payload),
    });
    return createSafeObject(event, { attack });
  }

  const attack = createSafeObject(event.attack, {
    path: reportedPath,
    metadata: limitLengthMetadata(masked.metadata, 4096),
    payload: masked.payload,
  });
  return createSafeObject(event, { attack });
}

function serializePayload(payload: unknown): string | undefined {
  if (payload === undefined) {
    return undefined;
  }

  return JSON.stringify(payload).substring(0, 4096);
}
