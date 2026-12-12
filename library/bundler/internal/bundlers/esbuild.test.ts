import * as t from "tap";
import { resolve } from "node:path";
import { zenEsbuildPlugin } from "../../index";
import { isNewInstrumentationUnitTest } from "../../../helpers/isNewInstrumentationUnitTest";
import { getMajorNodeVersion } from "../../../helpers/getNodeVersion";

// @esm-tests-skip

const cjsTestPath = resolve(__dirname, "fixtures", "hono-cjs-sqlite.cjs");
const esmTestPath = resolve(__dirname, "fixtures", "hono-esm-pg.mjs");

const options = {
  skip: getMajorNodeVersion() < 18 ? "Tests require Node.js 18+" : false,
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

t.test("it works in memory (ESM)", options, async (t) => {
  const { build } = await import("esbuild");
  const result = await build({
    entryPoints: [esmTestPath],
    bundle: true,
    platform: "node",
    format: "esm",
    plugins: [
      zenEsbuildPlugin({
        copyFiles: false,
      }),
    ],
    write: false,
  });

  t.equal(result.outputFiles?.length, 1);
  const code = result.outputFiles?.[0].text || "";

  t.match(code, /__instrumentInspectArgs.*"pg\.lib/);
  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentPackageLoaded/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("it works in memory (CJS)", options, async (t) => {
  const { build } = await import("esbuild");

  const result = await build({
    entryPoints: [cjsTestPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    plugins: [
      zenEsbuildPlugin({
        copyFiles: false,
      }),
    ],
    write: false,
  });

  t.equal(result.outputFiles?.length, 1);
  const code = result.outputFiles?.[0].text || "";

  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentPackageLoaded/);
  t.match(code, /__instrumentAccessLocalVariables\("sqlite3.lib/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("it throws error when outdir is missing", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [cjsTestPath],
      bundle: true,
      platform: "node",
      format: "cjs",
      plugins: [zenEsbuildPlugin()],
      write: false,
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: esbuild outdir is not set. Please set the outdir option in your esbuild config./
    );
  }
});

t.test("it throws error when external is invalid", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [esmTestPath],
      bundle: true,
      platform: "node",
      format: "esm",
      plugins: [zenEsbuildPlugin()],
      // @ts-expect-error testing invalid external option
      external: "test123",
      write: false,
    })
  );
  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: esbuild external option needs to be an array or undefined./
    );
  }
});

t.test("it throws error when output format is invalid", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [esmTestPath],
      bundle: true,
      platform: "node",
      format: "iife",
      plugins: [zenEsbuildPlugin()],
      write: false,
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: esbuild output format is set to unsupported value 'iife'. Please set it to 'cjs' or 'esm'./
    );
  }
});

t.test("it throws error when output format is missing", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [esmTestPath],
      bundle: true,
      platform: "node",
      plugins: [zenEsbuildPlugin()],
      write: false,
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(error.message, /Aikido: esbuild output format is undefined./);
  }
});

t.test("it throws error when bundle is false", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [esmTestPath],
      bundle: false,
      platform: "node",
      plugins: [zenEsbuildPlugin()],
      write: false,
      format: "esm",
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: esbuild bundling is not enabled. You do not need to use the Aikido esbuild plugin/
    );
  }
});

t.test("it throws error if packages are externalized", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [esmTestPath],
      bundle: true,
      platform: "node",
      plugins: [zenEsbuildPlugin()],
      write: false,
      format: "esm",
      packages: "external",
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: esbuild 'packages' option is set to 'external'./
    );
  }
});

t.test("it works when external is an array", options, async (t) => {
  const { build } = await import("esbuild");

  const result = await build({
    entryPoints: [cjsTestPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    plugins: [
      zenEsbuildPlugin({
        copyFiles: false,
      }),
    ],
    external: ["some-external-package"],
    write: false,
  });

  t.equal(result.outputFiles?.length, 1);
  const code = result.outputFiles?.[0].text || "";

  t.match(code, /__instrumentModifyArgs.*"hono.dist/);
  t.match(code, /@aikidosec\/firewall\/instrument\/internals/);
  t.match(code, /__instrumentPackageLoaded/);
  t.match(code, /__instrumentAccessLocalVariables\("sqlite3.lib/);
  t.notMatch(code, /function __instrumentInspectArgs/);
});

t.test("it throws if inject is invalid", options, async (t) => {
  const { build } = await import("esbuild");

  const error = await t.rejects(() =>
    build({
      entryPoints: [esmTestPath],
      bundle: true,
      platform: "node",
      plugins: [zenEsbuildPlugin()],
      write: false,
      format: "esm",
      // @ts-expect-error testing invalid inject option
      inject: { invalid: true },
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(error.message, /Aikido: esbuild inject option is not an array/);
  }
});

t.test("a failed build reports the real error", options, async (t) => {
  const { build } = await import("esbuild");
  const dir = t.testdir({
    "entry.js": `require("./does-not-exist");`,
  });

  const error = await t.rejects(() =>
    build({
      entryPoints: [resolve(dir, "entry.js")],
      bundle: true,
      platform: "node",
      format: "cjs",
      plugins: [zenEsbuildPlugin({ copyFiles: false })],
      write: false,
      logLevel: "silent",
    })
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(error.message, /Could not resolve/);
    // The missing instrument import check must not hide the real error
    t.notMatch(error.message, /Missing import of/);
  }
});

t.test("it respects the user's custom loader option", options, async (t) => {
  const { build } = await import("esbuild");
  const dir = t.testdir({
    "entry.js": `export const el = <div>hello</div>;`,
  });

  const result = await build({
    entryPoints: [resolve(dir, "entry.js")],
    bundle: true,
    platform: "node",
    format: "esm",
    loader: { ".js": "jsx" },
    jsxFactory: "h",
    plugins: [zenEsbuildPlugin({ copyFiles: false })],
    write: false,
    logLevel: "silent",
  });

  t.match(result.outputFiles?.[0].text, /h\("div", null, "hello"\)/);
});

t.test("it does not pre-empt other plugins' onLoad", options, async (t) => {
  const { build } = await import("esbuild");
  const dir = t.testdir({
    "entry.js": `export { value } from "./virtual-content.js";`,
    "virtual-content.js": `export const value = "from disk";`,
  });

  const result = await build({
    entryPoints: [resolve(dir, "entry.js")],
    bundle: true,
    platform: "node",
    format: "esm",
    plugins: [
      zenEsbuildPlugin({ copyFiles: false }),
      {
        name: "other-plugin",
        setup(build) {
          build.onLoad({ filter: /virtual-content\.js$/ }, () => ({
            contents: `export const value = "from other plugin";`,
            loader: "js",
          }));
        },
      },
    ],
    write: false,
    logLevel: "silent",
  });

  t.match(result.outputFiles?.[0].text, /from other plugin/);
  t.notMatch(result.outputFiles?.[0].text, /from disk/);
});

t.test("parallel builds do not share state", options, async (t) => {
  const { build } = await import("esbuild");

  // The CJS build has the instrument import, the ESM build must not have it
  const [cjs, esm] = await Promise.all([
    build({
      entryPoints: [cjsTestPath],
      bundle: true,
      platform: "node",
      format: "cjs",
      plugins: [zenEsbuildPlugin({ copyFiles: false })],
      write: false,
    }),
    build({
      entryPoints: [esmTestPath],
      bundle: true,
      platform: "node",
      format: "esm",
      plugins: [zenEsbuildPlugin({ copyFiles: false })],
      write: false,
    }),
  ]);

  t.match(
    cjs.outputFiles?.[0].text,
    /__instrumentAccessLocalVariables\("sqlite3.lib/
  );
  t.match(esm.outputFiles?.[0].text, /__instrumentInspectArgs.*"pg\.lib/);
});

t.test("rebuilds reset the build state", options, async (t) => {
  const { context } = await import("esbuild");

  const ctx = await context({
    entryPoints: [cjsTestPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    plugins: [zenEsbuildPlugin({ copyFiles: false })],
    write: false,
  });

  try {
    const first = await ctx.rebuild();
    const second = await ctx.rebuild();

    // SCA call is inserted again, as the state was reset
    t.match(first.outputFiles?.[0].text, /__instrumentPackageLoaded\("hono"/);
    t.match(second.outputFiles?.[0].text, /__instrumentPackageLoaded\("hono"/);
  } finally {
    await ctx.dispose();
  }
});
