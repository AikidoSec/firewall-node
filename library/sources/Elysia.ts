import { Hooks } from "../agent/hooks/Hooks";
import { Wrapper } from "../agent/Wrapper";
import { wrapRequestHandler } from "./elysia/wrapRequestHandler";
import { wrapExport } from "../agent/hooks/wrapExport";
import { isPlainObject } from "../helpers/isPlainObject";

const REQUEST_HOOKS = new Set([
  "request",
  "parse",
  "transform",
  "derive",
  "resolve",
  "beforeHandle",
  "afterHandle",
  "mapResponse",
  "afterResponse",
  "error",
]);

type Wrappable = Parameters<typeof wrapRequestHandler>[0];

export class Elysia implements Wrapper {
  private wrapHook(hook: unknown): unknown {
    if (typeof hook === "function") {
      return wrapRequestHandler(hook as Wrappable);
    }

    if (Array.isArray(hook)) {
      return hook.map((item) => this.wrapHook(item));
    }

    if (isPlainObject(hook) && typeof hook.fn === "function") {
      return { ...hook, fn: wrapRequestHandler(hook.fn as Wrappable) };
    }

    return hook;
  }

  // Wraps the known hooks in per-route option objects,
  // e.g. `app.get("/", handler, { beforeHandle: fn })`
  private wrapHookObject(obj: Record<string, unknown>) {
    const result: Record<string, unknown> = { ...obj };
    for (const key of Object.keys(result)) {
      if (REQUEST_HOOKS.has(key)) {
        result[key] = this.wrapHook(result[key]);
      }
    }
    return result;
  }

  // add(method, path, handler, localHook, options)
  private wrapArgs(args: unknown[]) {
    return args.map((arg, index) => {
      if (index === 2 && typeof arg === "function") {
        return wrapRequestHandler(arg as Wrappable);
      }

      if (index === 3 && isPlainObject(arg)) {
        return this.wrapHookObject(arg);
      }

      return arg;
    });
  }

  // on(type, handlers) or on(options, type, handlers)
  private wrapOnArgs(args: unknown[]) {
    const typeIndex = args.findIndex((arg) => typeof arg === "string");
    if (typeIndex === -1 || !REQUEST_HOOKS.has(args[typeIndex] as string)) {
      return args;
    }

    return args.map((arg, index) =>
      index > typeIndex ? this.wrapHook(arg) : arg,
    );
  }

  wrap(hooks: Hooks) {
    hooks
      .addPackage("elysia")
      .withVersion("^1.4.0")
      .onRequire((exports, pkgInfo) => {
        const newExports = Object.create(exports);

        // Elysia's CJS bundle defines lazy getters for all exports
        // Accessing exports.Elysia during module initialization (which happens during
        // circular dependency loading) does not work.
        //
        // We define a lazy getter on newExports.Elysia so prototype wrapping is
        // deferred until the first time user code accesses the class.

        let instrumented = false;
        Object.defineProperty(newExports, "Elysia", {
          configurable: true,
          enumerable: true,
          get: () => {
            const ElysiaClass = exports.Elysia;
            if (!ElysiaClass) {
              return ElysiaClass;
            }

            if (!instrumented) {
              instrumented = true;
              wrapExport(ElysiaClass.prototype, "add", pkgInfo, {
                kind: undefined,
                modifyArgs: (args) => this.wrapArgs(args),
              });
              wrapExport(ElysiaClass.prototype, "on", pkgInfo, {
                kind: undefined,
                modifyArgs: (args) => this.wrapOnArgs(args),
              });
            }

            return ElysiaClass;
          },
        });

        return newExports;
      })
      .addMultiFileInstrumentation(
        [
          "dist/index.js", // CJS
          "dist/index.mjs", // ESM
        ],
        [
          {
            nodeType: "MethodDefinition",
            name: "add",
            operationKind: undefined,
            modifyArgs: (args) => this.wrapArgs(args),
          },
          {
            nodeType: "MethodDefinition",
            name: "on",
            operationKind: undefined,
            modifyArgs: (args) => this.wrapOnArgs(args),
          },
        ],
      );
  }
}
