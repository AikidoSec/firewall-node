import { isZenError } from "../../helpers/zenError";
import type { Context } from "../Context";

export function recordError(context: Context | undefined, error: unknown) {
  if (!context || context.error || isZenError(error)) {
    return;
  }

  context.error = { value: error };
}
