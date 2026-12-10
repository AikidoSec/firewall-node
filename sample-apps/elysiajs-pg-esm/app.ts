import { Elysia, t } from "elysia";
import { node } from "@elysia/node";
import { createConnection } from "./db.ts";
import Zen from "@aikidosec/firewall";
import { readdirSync } from "node:fs";

const db = await createConnection();

new Elysia({ adapter: node() })
  .get("/", () => "Hello world")
  .onBeforeHandle(Zen.elysiaHandler)
  .post(
    "/add",
    async ({ body, status }) => {
      // Insecure
      await db.query(`INSERT INTO cats_7 (petname) VALUES ('${body.name}');`);
      return status(200, "OK");
    },
    {
      body: t.Object({
        name: t.String(),
      }),
    }
  )
  .get("/clear", async ({ status }) => {
    await db.query("DELETE FROM cats_7;");
    return status(200, "Table cleared");
  })
  .get("/error-signals/throws", () => {
    throw new Error("error-signals: thrown");
  })
  .get("/error-signals/async-rejects", async () => {
    await Promise.resolve();
    throw new Error("error-signals: async rejects");
  })
  .get("/error-signals/handled-400", ({ status }) => {
    throw status(400, "error-signals: handled 400");
  })
  .get("/error-signals/attack", ({ query }) => {
    readdirSync(query.directory as string);
    return "ok";
  })
  .listen(process.env.PORT || 4000, ({ hostname, port }) => {
    console.log(`Server is running at ${hostname}:${port}`);
  });

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    await db.end();
    process.exit(0);
  });
}
