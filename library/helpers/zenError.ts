// Errors thrown by Zen that should never be reported as error signals
const zenErrors = new WeakSet<object>();

export function markAsZenError<T extends Error>(error: T): T {
  zenErrors.add(error);
  return error;
}

export function isZenError(error: unknown): boolean {
  return typeof error === "object" && error !== null && zenErrors.has(error);
}
