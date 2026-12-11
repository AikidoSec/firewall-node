// This file is injected into ESM bundles (via esbuild's `inject` option).
// Zen's instrumentation inserts `require(...)` calls and the bundled
// CommonJS dependencies may use `require`, `__filename` and `__dirname`,
// which don't exist in ES modules. This shim defines them as globals so
// that the bundled output keeps working when run as ESM.
// Only needed for esbuild!
import { createRequire } from "node:module";
import path from "node:path";
import url from "node:url";

globalThis.require = createRequire(import.meta.url);
globalThis.__filename = url.fileURLToPath(import.meta.url);
globalThis.__dirname = path.dirname(globalThis.__filename);
