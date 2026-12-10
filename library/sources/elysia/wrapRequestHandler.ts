import type { Context as ElysiaContext } from "elysia";
import { getContext, runWithContext } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";
import { contextFromRequest } from "./contextFromRequest";

type ElysiaHandler = (ctx: ElysiaContext, ...rest: unknown[]) => unknown;

export function wrapRequestHandler(handler: ElysiaHandler): ElysiaHandler {
  return async function wrapped(
    this: unknown,
    ctx: ElysiaContext,
    ...rest: unknown[]
  ) {
    const context = contextFromRequest(ctx);

    return await runWithContext(context, async () => {
      try {
        return await handler.call(this, ctx, ...rest);
      } catch (error) {
        recordError(getContext(), error);
        throw error;
      }
    });
  };
}
