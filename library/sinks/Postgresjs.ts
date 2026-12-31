import { Hooks } from "../agent/hooks/Hooks";
import { InterceptorResult } from "../agent/hooks/InterceptorResult";
import { Wrapper } from "../agent/Wrapper";
import { getContext } from "../agent/Context";
import { SQLDialect } from "../vulnerabilities/sql-injection/dialects/SQLDialect";
import { SQLDialectPostgres } from "../vulnerabilities/sql-injection/dialects/SQLDialectPostgres";
import {
  type InspectArgsInterceptor,
  wrapExport,
} from "../agent/hooks/wrapExport";
import { checkContextForSqlInjectionAndIdor } from "../vulnerabilities/checkContextForSqlInjectionAndIdor";
import type { PartialWrapPackageInfo } from "../agent/hooks/WrapPackageInfo";
import type { Package } from "../agent/hooks/Package";

type V4Query = {
  executed: boolean;
  tagged: boolean;
  strings: string[];
  text: string;
  parameters: unknown[];
  parts?: V4Query[]; // Set for sql.batch([...])
};

export class Postgresjs implements Wrapper {
  private readonly dialect: SQLDialect = new SQLDialectPostgres();

  private resolvePlaceholder(
    placeholder: string,
    params: unknown[] | undefined
  ): unknown {
    const match = /^\$(\d+)$/.exec(placeholder);
    if (!match || !params) {
      return undefined;
    }

    return params[Number.parseInt(match[1], 10) - 1];
  }

  private inspectQuery(
    args: unknown[],
    operation = "sql.unsafe"
  ): InterceptorResult {
    if (typeof args[0] !== "string" || args[0].length === 0) {
      return undefined;
    }

    const sql = args[0];
    const params = Array.isArray(args[1]) ? args[1] : undefined;

    return checkContextForSqlInjectionAndIdor({
      sql,
      operation,
      context: getContext(),
      dialect: this.dialect,
      resolvePlaceholder: (placeholder) =>
        this.resolvePlaceholder(placeholder, params),
    });
  }

  private inspectV4Query(query: V4Query): InterceptorResult {
    if (query.executed) {
      return undefined;
    }

    for (const part of query.parts || [query]) {
      // No SQL to check yet: sql.file(...) only reads the file after this
      if (part.strings.length === 0) {
        continue;
      }

      let args: unknown[];
      try {
        args = [part.text, part.parameters];
      } catch {
        // These getters build the query and throw if it's invalid, the driver will reject it too
        return undefined;
      }

      const result = this.inspectQuery(
        args,
        part.tagged ? "sql`...`" : "sql.unsafe"
      );
      if (result) {
        return result;
      }
    }

    return undefined;
  }

  // Every v4 query runs through Query.handle(), also inside transactions
  private wrapV4(pkg: Package) {
    const inspectArgs: InspectArgsInterceptor = (_args, _agent, query) =>
      this.inspectV4Query(query as V4Query);

    pkg
      .withVersion("^4.0.0")
      .onRequire((exports, pkgInfo) => {
        let isQueryWrapped = false;

        // v4 is ESM only: require() returns a read-only module namespace object
        return {
          ...exports,
          default: wrapExport(exports.default, undefined, pkgInfo, {
            kind: undefined,
            modifyReturnValue: (_args, sql: any) => {
              if (!isQueryWrapped) {
                isQueryWrapped = true;
                // The driver doesn't export Query
                const Query = sql.unsafe("").constructor;
                wrapExport(Query.prototype, "handle", pkgInfo, {
                  kind: "sql_op",
                  inspectArgs,
                });
              }
              return sql;
            },
          }),
        };
      })
      // Loads before query.js, without this entry we'd report v4 as not supported
      .addFileInstrumentation({ path: "src/index.js", functions: [] })
      .addFileInstrumentation({
        path: "src/query.js",
        functions: [
          {
            className: "Query",
            name: "handle",
            nodeType: "MethodDefinition",
            operationKind: "sql_op",
            inspectArgs,
          },
        ],
      });
  }

  wrap(hooks: Hooks) {
    const wrapExportsForCjs = (
      exports: unknown,
      pkgInfo: PartialWrapPackageInfo
    ) =>
      wrapExport(exports, undefined, pkgInfo, {
        kind: undefined,
        modifyReturnValue: (args, returnValue) => {
          wrapExport(returnValue, "unsafe", pkgInfo, {
            kind: "sql_op",
            inspectArgs: (args) => this.inspectQuery(args),
          });
          return returnValue;
        },
      });

    const pkg = hooks.addPackage("postgres");
    this.wrapV4(pkg);

    pkg
      .withVersion("^3.0.0")
      .onRequire((exports, pkgInfo) => wrapExportsForCjs(exports, pkgInfo))
      .addMultiFileInstrumentation(
        [
          "src/index.js", // ESM
          "cjs/src/index.js", // CJS
        ],
        [
          {
            name: "unsafe",
            nodeType: "FunctionDeclaration",
            operationKind: "sql_op",
            inspectArgs: (args) => this.inspectQuery(args),
          },
        ]
      );
  }
}
