import * as t from "tap";
import { resolve } from "path";
import { zenRolldownPlugin } from "../../index";
import { readFile } from "fs/promises";
import { getMajorNodeVersion } from "../../../helpers/getNodeVersion";
import { isNewInstrumentationUnitTest } from "../../../helpers/isNewInstrumentationUnitTest";

// @esm-tests-skip

const options = {
  skip:
    getMajorNodeVersion() < 20
      ? "Rolldown ESM builds require Node.js 20+"
      : false,
};

let restoreTestNewInstrumentationEnv = false;
t.before(() => {
  if (isNewInstrumentationUnitTest()) {
    // Skip replacing the import path for unit tests from @aikidosec/firewall/instrument/internals to the local path
    process.env.AIKIDO_TEST_NEW_INSTRUMENTATION = "false";
    restoreTestNewInstrumentationEnv = true;
  }
});

t.after(() => {
  if (restoreTestNewInstrumentationEnv) {
    process.env.AIKIDO_TEST_NEW_INSTRUMENTATION = "true";
  }
});

const cjsTestPath = resolve(__dirname, "fixtures", "hono-cjs-sqlite.cjs");
const esmTestPath = resolve(__dirname, "fixtures", "hono-esm-pg.mjs");

t.test("it works in memory (ESM)", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: esmTestPath,
    plugins: [
      zenRolldownPlugin({
        copyFiles: false,
      }),
    ],
  });

  const { output } = await bundle.generate({ format: "esm" });

  t.same(output.length > 0, true);
  const code = output[0].code;

  t.match(code, /__instrumentInspectArgs.*"pg\.lib/);
  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentPackageLoaded/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("it works when writing to temp file (ESM)", options, async (t) => {
  const tempDir = t.testdir();
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: esmTestPath,
    plugins: [
      zenRolldownPlugin({
        copyFiles: false,
      }),
    ],
  });

  await bundle.write({ format: "esm", dir: tempDir });

  // Read the generated file
  // noopengrep
  const bundledFile = await readFile(
    //noopengrep
    resolve(tempDir, "hono-esm-pg.js"),
    "utf-8"
  );

  t.same(bundledFile.length > 0, true);

  t.match(bundledFile, /__instrumentInspectArgs\("pg\.lib/);
  t.match(bundledFile, /__instrumentModifyArgs.*"hono.dist/);
  t.match(bundledFile, /@aikidosec\/firewall\/instrument\/internals/);
  t.notMatch(bundledFile, /function __instrumentInspectArgs/);
});

t.test("it throws error when output dir is not set", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: esmTestPath,
    plugins: [zenRolldownPlugin()],
  });

  const error = await t.rejects(() => bundle.write({ format: "esm" }));

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: rolldown output directory is not specified. Please set the 'output.dir' option in your rolldown config./
    );
  }
});

t.test("external option is not an array", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const error = await t.rejects(() =>
    rolldown({
      platform: "node",
      input: esmTestPath,
      plugins: [zenRolldownPlugin()],
      external: "test123",
    })
  );
  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: rolldown external option needs to be an array or undefined./
    );
  }
});

t.test("invalid output format", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: esmTestPath,
    plugins: [zenRolldownPlugin()],
  });

  const error = await t.rejects(() => bundle.write({ format: "iife" }));

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: rolldown output format is set to unsupported value 'iife'. Please set it to 'cjs' or 'esm'./
    );
  }
});

t.test("it works in memory (CJS)", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: cjsTestPath,
    plugins: [
      zenRolldownPlugin({
        copyFiles: false,
      }),
    ],
  });

  const { output } = await bundle.generate({ format: "cjs" });

  t.same(output.length > 0, true);
  const code = output[0].code;

  t.match(code, /__instrumentPackageLoaded/);
  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentAccessLocalVariables\("sqlite3.lib/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("it works in memory (no format)", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: esmTestPath,
    plugins: [
      zenRolldownPlugin({
        copyFiles: false,
      }),
    ],
  });

  const { output } = await bundle.generate({});

  t.same(output.length > 0, true);
  const code = output[0].code;

  t.match(code, /__instrumentInspectArgs.*"pg\.lib/);
  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentPackageLoaded/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("it works with external option as array", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const bundle = await rolldown({
    platform: "node",
    input: esmTestPath,
    external: ["test"],
    plugins: [
      zenRolldownPlugin({
        copyFiles: false,
      }),
    ],
  });

  const { output } = await bundle.generate({});

  t.same(output.length > 0, true);
  const code = output[0].code;

  t.match(code, /__instrumentInspectArgs.*"pg\.lib/);
  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentPackageLoaded/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("a failed build reports the real error", options, async (t) => {
  const { rolldown } = await import("rolldown");
  const dir = t.testdir({
    "entry.js": `require("./does-not-exist");`,
  });

  const error = await t.rejects(async () => {
    const bundle = await rolldown({
      platform: "node",
      input: resolve(dir, "entry.js"),
      plugins: [zenRolldownPlugin({ copyFiles: false })],
    });
    await bundle.generate({ format: "cjs" });
  });

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    // The missing instrument import check must not hide the real error
    t.notMatch(error.message, /Missing import of/);
  }
});

t.test("parallel builds do not share state", options, async (t) => {
  const { rolldown } = await import("rolldown");

  const run = async (input: string, format: "cjs" | "esm") => {
    const bundle = await rolldown({
      platform: "node",
      input,
      plugins: [zenRolldownPlugin({ copyFiles: false })],
    });
    const result = await bundle.generate({ format });
    return result.output[0].code;
  };

  const [cjs, esm] = await Promise.all([
    run(cjsTestPath, "cjs"),
    run(esmTestPath, "esm"),
  ]);

  t.match(cjs, /__instrumentModifyArgs.*"hono.dist/);
  t.match(esm, /__instrumentInspectArgs\("pg\.lib/);
});

t.test("it ignores module ids with a query", options, async (t) => {
  const { rolldown } = await import("rolldown");
  const dir = t.testdir({
    "entry.mjs": `import a from "foo/a.js?x.js"; console.log(a);`,
    node_modules: {
      foo: {
        "package.json": JSON.stringify({ name: "foo", version: "1.0.0" }),
        "a.js": "export default 1;",
      },
    },
  });

  const bundle = await rolldown({
    platform: "node",
    input: resolve(dir, "entry.mjs"),
    plugins: [
      {
        // Serves the query id like other bundler plugins do
        name: "serve-query-ids",
        load(id) {
          if (id.includes("?x.js")) {
            return "export default 1;";
          }
        },
      },
      zenRolldownPlugin({ copyFiles: false }),
    ],
  });
  const result = await bundle.generate({ format: "esm" });
  const code = result.output[0].code;

  t.match(code, /console\.log/);
  t.notMatch(code, /__instrumentPackageLoaded/);
});

t.test("it keeps source maps intact for user code", options, async (t) => {
  const dir = t.testdir({
    "prices.mts": `export function getPrice(sku: string): number {\n  throw new Error("Unknown SKU " + sku);\n}\n`,
    "app.mts": `import { Hono } from "hono";\nimport { getPrice } from "./prices.mjs";\nconst app = new Hono();\napp.get("/", (c) => c.text(String(getPrice("x"))));\nexport default app;\n`,
  });
  const { rolldown } = await import("rolldown");

  const warnings: string[] = [];
  const bundle = await rolldown({
    platform: "node",
    input: resolve(dir, "app.mts"),
    cwd: resolve(__dirname, "../../../.."),
    resolve: { alias: { "./prices.mjs": resolve(dir, "prices.mts") } },
    onLog: (level, log) => {
      if (level === "warn") {
        warnings.push(log.code || log.message);
      }
    },
    plugins: [zenRolldownPlugin({ copyFiles: false })],
  });

  const { output } = await bundle.generate({ format: "esm", sourcemap: true });
  const chunk = output.find((o) => o.type === "chunk");
  t.ok(chunk && chunk.type === "chunk");
  if (!chunk || chunk.type !== "chunk") {
    return;
  }

  t.notOk(warnings.includes("SOURCEMAP_BROKEN"), "no SOURCEMAP_BROKEN warning");
  t.ok(
    chunk.map?.sources.some((s) => s?.endsWith("prices.mts")),
    "map contains the original TypeScript source"
  );
});
