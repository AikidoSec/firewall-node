import * as t from "tap";
import { checkContextForSqlInjection } from "./checkContextForSqlInjection";
import { SQLDialectMySQL } from "./dialects/SQLDialectMySQL";
import { Context } from "../../agent/Context";
import { wrap } from "../../helpers/wrap";

t.beforeEach(() => {
  delete process.env.AIKIDO_BLOCK_INVALID_SQL;
});

t.test("it returns correct path", async () => {
  t.same(
    checkContextForSqlInjection({
      sql: "SELECT * FROM users WHERE id = '1' OR 1=1; -- '",
      operation: "mysql.query",
      dialect: new SQLDialectMySQL(),
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {},
        body: {
          id: "1' OR 1=1; --",
        },
        source: "express",
        route: "/",
        routeParams: {},
      },
    }),
    {
      operation: "mysql.query",
      kind: "sql_injection",
      source: "body",
      pathsToPayload: [".id"],
      metadata: {
        sql: "SELECT * FROM users WHERE id = '1' OR 1=1; -- '",
        dialect: "MySQL",
      },
      payload: "1' OR 1=1; --",
    }
  );
});

t.test("it returns correct path if the payload is an object key", async () => {
  const payload = "1' OR 1=1; --";

  t.same(
    checkContextForSqlInjection({
      sql: "SELECT * FROM users WHERE id = '1' OR 1=1; -- '",
      operation: "mysql.query",
      dialect: new SQLDialectMySQL(),
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {},
        body: {
          nested: {
            [payload]: "value",
          },
        },
        source: "express",
        route: "/",
        routeParams: {},
      },
    }),
    {
      operation: "mysql.query",
      kind: "sql_injection",
      source: "body",
      pathsToPayload: [`.nested.${payload}`],
      metadata: {
        sql: "SELECT * FROM users WHERE id = '1' OR 1=1; -- '",
        dialect: "MySQL",
      },
      payload,
    }
  );
});

t.test("warns about large SQL analyzed for SQL injection", async (t) => {
  const warnings: string[] = [];
  wrap(console, "warn", (originalWarn) => {
    t.teardown(() => {
      Object.defineProperty(console, "warn", { value: originalWarn });
    });

    return (...args: unknown[]) => {
      warnings.push(args.join(" "));
    };
  });

  const title = "private book title";
  const sql = `SELECT '${title}'`.padEnd(100_001, " ");
  const check = (input: string) =>
    checkContextForSqlInjection({
      sql,
      operation: "mysql.query",
      dialect: new SQLDialectMySQL(),
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {},
        body: { title: input },
        source: "express",
        route: "/",
        routeParams: {},
      },
    });

  t.equal(check("unrelated title"), undefined);
  t.same(warnings, []);

  t.equal(check(title), undefined);
  t.equal(warnings.length, 1);
  t.match(warnings[0], /placeholders instead/);
  t.notMatch(warnings[0], /private book title/);
});

// SQL that fails to tokenize: unmatched quote makes the tokenizer fail
const failingSQL = `SELECT * FROM comments WHERE comment = 'I'm writting you'`;
const failingInput = "I'm writting you";

function createFailingContext(): Context {
  return {
    cookies: {},
    headers: {},
    remoteAddress: "ip",
    method: "POST",
    url: "url",
    query: {},
    body: {
      comment: failingInput,
    },
    source: "express",
    route: "/",
    routeParams: {},
  };
}

t.test("it does not block failed tokenization by default", async () => {
  t.same(
    checkContextForSqlInjection({
      sql: failingSQL,
      operation: "mysql.query",
      dialect: new SQLDialectMySQL(),
      context: createFailingContext(),
    }),
    undefined
  );
});

t.test(
  "it blocks failed tokenization when AIKIDO_BLOCK_INVALID_SQL is true",
  async () => {
    process.env.AIKIDO_BLOCK_INVALID_SQL = "true";

    t.same(
      checkContextForSqlInjection({
        sql: failingSQL,
        operation: "mysql.query",
        dialect: new SQLDialectMySQL(),
        context: createFailingContext(),
      }),
      {
        operation: "mysql.query",
        kind: "sql_injection",
        source: "body",
        pathsToPayload: [".comment"],
        metadata: {
          sql: failingSQL,
          dialect: "MySQL",
          failedToTokenize: "true",
        },
        payload: failingInput,
      }
    );
  }
);
