import type { MiddlewareHandler } from "hono";
import { Hooks } from "../agent/hooks/Hooks";
import { Wrapper } from "../agent/Wrapper";
import { wrapRequestHandler } from "./hono/wrapRequestHandler";
import { wrapExport } from "../agent/hooks/wrapExport";
import { wrapNewInstance } from "../agent/hooks/wrapNewInstance";

const METHODS = [
  "get",
  "post",
  "put",
  "delete",
  "options",
  "patch",
  "query",
  "all",
  "on",
  "use",
  "notFound",
] as const;

function isHonoInstance(
  instance: unknown
): instance is { notFound: (...args: unknown[]) => unknown } {
  return (
    typeof instance === "object" &&
    instance !== null &&
    "notFound" in instance &&
    typeof instance.notFound === "function"
  );
}

export class Hono implements Wrapper {
  // Wrap all the functions passed to hono.METHOD(...)
  // Examples:
  // hono.METHOD(path, handler)
  // hono.METHOD(path, middleware, handler)
  // hono.METHOD(path, middleware, middleware, ..., handler)
  // hono.use(middleware)
  // hono.use(middleware, middleware, ...)
  private wrapArgs(args: unknown[]) {
    return args.map((arg) => {
      // Ignore non-function arguments
      if (typeof arg !== "function") {
        return arg;
      }

      return wrapRequestHandler(arg as MiddlewareHandler);
    });
  }

  wrap(hooks: Hooks) {
    hooks
      .addPackage("hono")
      .withVersion("^5.0.0 || ^4.0.0")
      .onRequire((exports, pkgInfo) => {
        const newExports = Object.create(exports);

        wrapNewInstance(newExports, "Hono", pkgInfo, (instance) => {
          METHODS.forEach((method) => {
            if (typeof instance[method] === "function") {
              wrapExport(instance, method, pkgInfo, {
                kind: undefined,
                modifyArgs: this.wrapArgs,
              });
            }
          });
        });

        return newExports;
      })
      .addMultiFileInstrumentation(
        [
          "dist/hono-base.js", // ESM
          "dist/cjs/hono-base.js", // CJS
        ],
        [
          {
            nodeType: "MethodDefinition",
            name: "constructor",
            operationKind: undefined,
            inspectArgs: (_args, _agent, instance) => {
              if (isHonoInstance(instance)) {
                wrapExport(
                  instance,
                  "notFound",
                  { name: "hono", type: "external" },
                  { kind: undefined, modifyArgs: this.wrapArgs }
                );
              }
            },
          },
          {
            nodeType: "MethodDefinition",
            name: "addRoute",
            operationKind: undefined,
            modifyArgs: (args) => {
              return this.wrapArgs(args);
            },
          },
        ]
      );
  }
}
