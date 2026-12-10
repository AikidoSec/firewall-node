import { Hooks } from "../agent/hooks/Hooks";
import { Wrapper } from "../agent/Wrapper";
import { wrapRequestHandler } from "./elysia/wrapRequestHandler";
import { wrapExport } from "../agent/hooks/wrapExport";
import { isPlainObject } from "../helpers/isPlainObject";

export class Elysia implements Wrapper {
  // Wraps the hooks in per-route option objects,
  // e.g. `app.get("/", handler, { beforeHandle: fn })`
  private wrapHookObject(obj: Record<string, unknown>) {
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === "function") {
        obj[key] = wrapRequestHandler(
          value as Parameters<typeof wrapRequestHandler>[0]
        );
      } else if (Array.isArray(value)) {
        obj[key] = this.wrapOnArgs(value);
      }
    }

    return obj;
  }

  private wrapArgs(args: unknown[]) {
    return args.map((arg) => {
      if (isPlainObject(arg)) {
        return this.wrapHookObject(arg);
      }

      if (typeof arg !== "function") {
        return arg;
      }

      return wrapRequestHandler(
        arg as Parameters<typeof wrapRequestHandler>[0]
      );
    });
  }

  private wrapOnArgs(args: unknown[]) {
    return args.map((arg) => {
      if (typeof arg === "function") {
        return wrapRequestHandler(
          arg as Parameters<typeof wrapRequestHandler>[0]
        );
      }

      if (Array.isArray(arg)) {
        return arg.map((item) => {
          if (typeof item === "function") {
            return wrapRequestHandler(
              item as Parameters<typeof wrapRequestHandler>[0]
            );
          }
          return item;
        });
      }

      if (isPlainObject(arg)) {
        return this.wrapHookObject(arg);
      }

      return arg;
    });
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
        ]
      );
  }
}
