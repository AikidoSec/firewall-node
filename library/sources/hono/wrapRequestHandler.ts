import type { Handler, MiddlewareHandler } from "hono";
import { getContext, runWithContext } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";
import { contextFromRequest } from "./contextFromRequest";
import { wrapRequestBodyParsing } from "./wrapRequestBodyParsing";

export function wrapRequestHandler(
  handler: Handler | MiddlewareHandler
): MiddlewareHandler {
  return async (c, next) => {
    const context = contextFromRequest(c);

    return await runWithContext(context, async () => {
      wrapRequestBodyParsing(c.req);

      try {
        return await handler(c, next);
      } catch (error) {
        recordError(getContext(), error);
        throw error;
      }
    });
  };
}
