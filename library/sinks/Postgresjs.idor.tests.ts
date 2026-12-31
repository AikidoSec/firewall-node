import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import * as t from "tap";
import { runWithContext, type Context } from "../agent/Context";
import { startTestAgent } from "../helpers/startTestAgent";
import { isEsmUnitTest } from "../helpers/isEsmUnitTest";
import { Postgresjs } from "./Postgresjs";

const tenantId = "org_123";
const tableName = "cats_postgresjs_idor";

const context: Context = {
  remoteAddress: "::1",
  method: "GET",
  url: "http://localhost:4000",
  query: {},
  headers: {},
  body: {},
  cookies: {},
  routeParams: {},
  source: "express",
  route: "/cats",
  tenantId,
};

export async function createPostgresjsIdorTests(packageName: string) {
  t.test("IDOR protection for Postgres.js", async (t) => {
    const agent = startTestAgent({
      wrappers: [new Postgresjs()],
      rewrite: {
        postgres: packageName,
      },
    });

    let postgres = require(packageName) as typeof import("postgres-v3");

    if (isEsmUnitTest() || typeof postgres !== "function") {
      // @ts-expect-error ESM not covered by types
      postgres = postgres.default;
    }

    const sql = postgres("postgres://root:password@127.0.0.1:27016/main_db");

    try {
      await sql`
      CREATE TABLE IF NOT EXISTS ${sql(tableName)} (
        petname varchar(255),
        tenant_id varchar(255)
      )
    `;
      await sql`TRUNCATE ${sql(tableName)}`;
      await sql`
      INSERT INTO ${sql(tableName)} (petname, tenant_id)
      VALUES (${"Fluffy"}, ${tenantId})
    `;

      agent.setIdorProtectionConfig({
        tenantColumnName: "tenant_id",
        excludedTables: [],
        requireTenantId: false,
      });

      await t.test("allows a matching tenant parameter", async (t) => {
        const rows = await runWithContext(
          context,
          async () =>
            await sql.unsafe(
              `SELECT petname FROM ${tableName} WHERE petname = $1 AND tenant_id = $2`,
              ["Fluffy", tenantId]
            )
        );

        t.same(rows, [{ petname: "Fluffy" }]);
      });

      await t.test("blocks a different tenant parameter", async (t) => {
        await t.rejects(
          runWithContext(
            context,
            async () =>
              await sql.unsafe(
                `SELECT petname FROM ${tableName} WHERE petname = $1 AND tenant_id = $2`,
                ["Fluffy", "org_456"]
              )
          ),
          {
            message:
              "Zen IDOR protection: query on table 'cats_postgresjs_idor' filters 'tenant_id' with value 'org_456' but tenant ID is 'org_123'",
          }
        );
      });

      await t.test("blocks a missing tenant filter", async (t) => {
        await t.rejects(
          runWithContext(
            context,
            async () => await sql.unsafe(`SELECT petname FROM ${tableName}`)
          ),
          {
            message:
              "Zen IDOR protection: query on table 'cats_postgresjs_idor' is missing a filter on column 'tenant_id'",
          }
        );
      });

      if (packageName === "postgres-v4") {
        await testV4Queries(t, postgres);
        return;
      }

      await t.test("does not inspect tagged templates", async (t) => {
        const rows = await runWithContext(
          context,
          async () => await sql`SELECT petname FROM ${sql(tableName)}`
        );

        t.same(rows, [{ petname: "Fluffy" }]);
      });
    } finally {
      await sql.end();
    }
  });
}

async function testV4Queries(
  t: Pick<typeof import("tap"), "test">,
  postgres: typeof import("postgres-v3")
) {
  const url = "postgres://root:password@127.0.0.1:27016/main_db";
  const sql = postgres(url);
  const camelSql = postgres(url, { transform: postgres.camel });

  const directory = mkdtempSync(join(tmpdir(), "zen-postgresjs-"));
  const sqlFile = join(directory, "cats.sql");
  writeFileSync(sqlFile, "SELECT * FROM cats_v4_idor");

  const missingFilter =
    "Zen IDOR protection: query on table 'cats_v4_idor' is missing a filter on column 'tenant_id'";
  const wrongFilter =
    "Zen IDOR protection: query on table 'cats_v4_idor' filters 'tenant_id' with value 'org_456' but tenant ID is 'org_123'";
  const wrongInsert =
    "Zen IDOR protection: INSERT on table 'cats_v4_idor' sets 'tenant_id' to 'org_456' but tenant ID is 'org_123'";

  const allowed: Record<string, () => PromiseLike<unknown>> = {
    "tagged template": () =>
      sql`SELECT * FROM cats_v4_idor WHERE tenant_id = ${tenantId}`,
    "nested fragments": () =>
      sql`SELECT * FROM ${sql("cats_v4_idor")} ${sql`WHERE tenant_id = ${tenantId}`} ${sql.unsafe("ORDER BY petname")}`,
    "insert helper": () =>
      sql`INSERT INTO cats_v4_idor ${sql({ petname: "Felix", tenant_id: tenantId })}`,
    "update helper": () =>
      sql`UPDATE cats_v4_idor SET ${sql({ petname: "Tom" })} WHERE tenant_id = ${tenantId}`,
    "column name transform": () =>
      camelSql`INSERT INTO cats_v4_idor ${camelSql({ petname: "Felix", tenantId })}`,
    "transaction with savepoint": () =>
      sql.begin((tx) =>
        tx.savepoint(
          (sp) => sp`SELECT * FROM cats_v4_idor WHERE tenant_id = ${tenantId}`
        )
      ),
    "listen and unlisten": async () => {
      const { unlisten } = await sql.listen("cats_v4_idor", () => {});
      await unlisten();
    },
    "sql.file, which is not checked": () => sql.file(sqlFile),
  };

  const blocked: Record<string, [() => PromiseLike<unknown>, string]> = {
    "tagged template without filter": [
      () => sql`SELECT * FROM cats_v4_idor`,
      missingFilter,
    ],
    "wrong tenant in nested fragment": [
      () =>
        sql`SELECT * FROM cats_v4_idor WHERE petname = ${"Tom"} ${sql`AND tenant_id = ${"org_456"}`}`,
      wrongFilter,
    ],
    "wrong tenant in second row of insert helper": [
      () =>
        sql`INSERT INTO cats_v4_idor ${sql([
          { petname: "Felix", tenant_id: tenantId },
          { petname: "Tom", tenant_id: "org_456" },
        ])}`,
      wrongInsert,
    ],
    "tagged template in transaction": [
      () => sql.begin((tx) => tx`SELECT * FROM cats_v4_idor`),
      missingFilter,
    ],
    "sql.unsafe in transaction": [
      () => sql.begin((tx) => tx.unsafe("SELECT * FROM cats_v4_idor")),
      missingFilter,
    ],
    "reserved connection": [
      async () => {
        const reserved = await sql.reserve();
        try {
          return await reserved`SELECT * FROM cats_v4_idor`;
        } finally {
          reserved.release();
        }
      },
      missingFilter,
    ],
    "query in batch": [
      () =>
        // @ts-expect-error batch is new in v4, we use the v3 types
        sql.batch([sql`SELECT 1`, sql`SELECT * FROM cats_v4_idor`]),
      missingFilter,
    ],
  };

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS cats_v4_idor (
        petname varchar(255),
        tenant_id varchar(255)
      )
    `;

    for (const [name, query] of Object.entries(allowed)) {
      await t.test(`allows ${name}`, async (t) => {
        await runWithContext(context, async () => await query());
        t.pass();
      });
    }

    for (const [name, [query, message]] of Object.entries(blocked)) {
      await t.test(`blocks ${name}`, async (t) => {
        await t.rejects(
          runWithContext(context, async () => await query()),
          { message }
        );
      });
    }
  } finally {
    await sql.end();
    await camelSql.end();
    rmSync(directory, { recursive: true });
  }
}
