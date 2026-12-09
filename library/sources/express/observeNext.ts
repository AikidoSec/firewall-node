import type { Context } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";

// "route" and "router" are used by express to skip to the next route / router
function isError(value: unknown) {
  return !!value && value !== "route" && value !== "router";
}

export function observeNext(
  next: Function,
  context: Context | undefined
): Function {
  return function observedNext(this: unknown, error?: unknown) {
    if (isError(error)) {
      recordError(context, error);
    }

    return next.apply(this, arguments);
  };
}
