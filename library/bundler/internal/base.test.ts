import * as t from "tap";
import { join } from "node:path";
import { createBuildState, onBuildEnd, transform } from "./base";

// @esm-tests-skip

t.test("calling onBuildEnd throws if not options are set", async (t) => {
  const error = await t.rejects(() =>
    onBuildEnd(createBuildState(), undefined, {})
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: Output format is undefined at build end. This is likely a bug in the bundler plugin./
    );
  }
});

t.test("calling onBuildEnd without output dir throws error", async (t) => {
  const error = await t.rejects(() =>
    onBuildEnd(
      createBuildState(),
      {
        outputFormat: "esm",
      },
      {}
    )
  );

  t.ok(error instanceof Error);
  if (error instanceof Error) {
    t.match(
      error.message,
      /Aikido: Output directory is undefined at build end. This is likely a bug in the bundler plugin./
    );
  }
});

t.test(
  "calling onBuildEnd without output dir does not throw if copyFiles is false",
  async (t) => {
    onBuildEnd(
      createBuildState(),
      {
        outputFormat: "esm",
      },
      {
        copyFiles: false,
      }
    );
    t.end();
  }
);

t.test(
  "@aikidosec/firewall/instrument is forbidden in esm builds in user code",
  async (t) => {
    const state = createBuildState();
    transform(
      state,
      `import { something } from '@aikidosec/firewall/instrument';`,
      "test-file.ts"
    );

    const error = await t.rejects(() =>
      onBuildEnd(
        state,
        {
          outputFormat: "esm",
          outDir: "dist",
        },
        {}
      )
    );

    t.ok(error instanceof Error);
    if (error instanceof Error) {
      t.match(
        error.message,
        /Aikido: Detected import of '@aikidosec\/firewall\/instrument' in your code while building an ESM bundle./
      );
    }
  }
);

t.test(
  "@aikidosec/firewall/instrument is missing in cjs builds in user code",
  async (t) => {
    const state = createBuildState();
    transform(state, `require('some-other-package');`, "test-file.js");

    const error = await t.rejects(() =>
      onBuildEnd(
        state,
        {
          outputFormat: "cjs",
          outDir: "dist",
        },
        {}
      )
    );

    t.ok(error instanceof Error);
    if (error instanceof Error) {
      t.match(
        error.message,
        /Aikido: Missing import of '@aikidosec\/firewall\/instrument' in your code while building a CJS bundle./
      );
    }
  }
);

t.test(
  "calling onBuildEnd can't find lib if unit test env is false",
  {
    // The built-in runner copies the library's package.json next to the tests,
    // so "@aikidosec/firewall" resolves via self-reference and never throws
    skip: process.env.AIKIDO_BUILTIN_TEST_RUNNER === "true",
  },
  async (t) => {
    process.env.AIKIDO_UNIT_TESTS = "0";
    const error = await t.rejects(() =>
      onBuildEnd(
        createBuildState(),
        {
          outputFormat: "esm",
          outDir: t.testdir(),
        },
        {}
      )
    );

    t.ok(error instanceof Error);
    if (error instanceof Error) {
      t.match(error.message, /Cannot find module/);
    }

    process.env.AIKIDO_UNIT_TESTS = "1";
  }
);

t.test("build states are independent of each other", async (t) => {
  const stateA = createBuildState();
  const stateB = createBuildState();

  transform(
    stateA,
    `import { something } from '@aikidosec/firewall/instrument';`,
    "test-file.ts"
  );

  t.equal(stateA.importFound, true);
  t.equal(stateB.importFound, false);

  // Only state A has the import, so only state B fails for a CJS build
  await t.resolves(() =>
    onBuildEnd(
      stateA,
      { outputFormat: "cjs", outDir: "dist" },
      { copyFiles: false }
    )
  );
  await t.rejects(() =>
    onBuildEnd(
      stateB,
      { outputFormat: "cjs", outDir: "dist" },
      { copyFiles: false }
    )
  );
});

t.test("it inserts the SCA call only once per package", async (t) => {
  const state = createBuildState();
  const id = join(__dirname, "../../node_modules/semver/index.js");

  const first = transform(state, "module.exports = 1;", id);
  t.match(first.code, /__instrumentPackageLoaded\("semver"/);
  t.equal(state.instrumentedForSCA.size, 1);

  const second = transform(state, "module.exports = 2;", id);
  t.notMatch(second.code, /__instrumentPackageLoaded/);
});

t.test("a failing SCA transformation does not throw", async (t) => {
  const state = createBuildState();
  const id = join(__dirname, "../../node_modules/semver/index.js");
  const invalidCode = "this is ( not valid javascript";

  const result = transform(state, invalidCode, id);

  t.equal(result.code, invalidCode);
  // Package is not marked as reported, so another file can still report it
  t.equal(state.instrumentedForSCA.size, 0);

  const retry = transform(state, "module.exports = 1;", id);
  t.match(retry.code, /__instrumentPackageLoaded\("semver"/);
});

t.test("it skips virtual modules and ids with a query", async (t) => {
  const state = createBuildState();
  const base = join(__dirname, "../../node_modules/semver/index.js");

  for (const id of [`${base}?raw`, `${base}?x.js`, `\0${base}`]) {
    const result = transform(state, "module.exports = 1;", id);
    t.equal(result.code, "module.exports = 1;");
  }

  t.equal(state.instrumentedForSCA.size, 0);
});
