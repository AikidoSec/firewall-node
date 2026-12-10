import { createSafeObject } from "../../helpers/createSafeObject";
import type { Context, User } from "../Context";
import type { ErrorSignal, ErrorSignalMetadata } from "./Signal";

const MAX_ERROR_TYPE_LENGTH = 256;
const MAX_MESSAGE_LENGTH = 1024;
const MAX_STACK_TRACE_LENGTH = 8192;

function limit(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string" || value.length === 0) {
    return undefined;
  }

  return value.length > maxLength ? value.substring(0, maxLength) : value;
}

function readProperty(object: object, key: string): unknown {
  try {
    return Object.hasOwn(object, key)
      ? (object as Record<string, unknown>)[key]
      : undefined;
  } catch {
    // Getters on user-defined errors can throw
    return undefined;
  }
}

function getClassName(object: object): unknown {
  const prototype = Object.getPrototypeOf(object);
  if (!prototype || prototype === Object.prototype) {
    return undefined;
  }

  const constructor = readProperty(prototype, "constructor");
  return typeof constructor === "function" ? constructor.name : undefined;
}

export function buildErrorSignalMetadata(error: unknown): ErrorSignalMetadata {
  const metadata: ErrorSignalMetadata = createSafeObject({});

  if (typeof error === "string") {
    const message = limit(error, MAX_MESSAGE_LENGTH);
    if (message) {
      metadata.message = message;
    }
    return metadata;
  }

  if (typeof error !== "object" || error === null) {
    return metadata;
  }

  const errorType = limit(
    readProperty(error, "name") ?? getClassName(error),
    MAX_ERROR_TYPE_LENGTH
  );
  if (errorType) {
    metadata.errorType = errorType;
  }

  const message = limit(readProperty(error, "message"), MAX_MESSAGE_LENGTH);
  if (message) {
    metadata.message = message;
  }

  const stackTrace = limit(
    readProperty(error, "stack"),
    MAX_STACK_TRACE_LENGTH
  );
  if (stackTrace) {
    metadata.stackTrace = stackTrace;
  }

  return metadata;
}

export function buildErrorSignal(
  error: unknown,
  context: Context
): ErrorSignal | undefined {
  if (!context.remoteAddress) {
    return undefined;
  }

  const signal: ErrorSignal = createSafeObject({
    type: "error",
    time: Date.now(),
    request: createSafeObject({
      ipAddress: context.remoteAddress,
      source: context.source,
    }),
    metadata: buildErrorSignalMetadata(error),
  });

  const method = readProperty(context, "method");
  if (typeof method === "string" && method) {
    signal.request.method = method;
  }

  const userAgent = readProperty(context.headers, "user-agent");
  if (typeof userAgent === "string") {
    signal.request.userAgent = userAgent;
  }

  const route = readProperty(context, "route");
  if (typeof route === "string" && route) {
    signal.request.route = route;
  }

  const user = readProperty(context, "user");
  if (typeof user === "object" && user !== null) {
    signal.user = user as User;
  }

  return signal;
}
