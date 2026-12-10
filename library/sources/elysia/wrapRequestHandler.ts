import type { Context as ElysiaContext } from "elysia";
import { getContext, runWithContext } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";
import { contextFromRequest } from "./contextFromRequest";

type ElysiaHandler = (ctx: ElysiaContext) => unknown;

export function wrapRequestHandler(handler: ElysiaHandler): ElysiaHandler {
  return async (ctx: ElysiaContext) => {
    const context = contextFromRequest(ctx);

    return await runWithContext(context, async () => {
      try {
        return await handler(ctx);
      } catch (error) {
        recordError(getContext(), error);
        throw error;
      }
    });
  };
}
