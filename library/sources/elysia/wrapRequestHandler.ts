import type { Context as ElysiaContext } from "elysia";
import { getContext, runWithContext } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";
import { contextFromRequest } from "./contextFromRequest";

type ElysiaHandler = (ctx: ElysiaContext, ...rest: unknown[]) => unknown;

const zenWrappedSymbol = Symbol("zen.elysia.wrapped");

export function wrapRequestHandler(handler: ElysiaHandler): ElysiaHandler {
  if ((handler as { [zenWrappedSymbol]?: boolean })[zenWrappedSymbol]) {
    return handler;
  }

  const wrapped = async function wrapped(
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

  Object.defineProperty(wrapped, zenWrappedSymbol, { value: true });

  return wrapped;
}
