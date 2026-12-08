import * as t from "tap";
import { createHonoTests } from "./Hono.tests";

const supportsRequireEsm =
  (process.features as { require_module?: boolean }).require_module === true;

if (supportsRequireEsm) {
  createHonoTests("hono-v5");
} else {
  t.skip(
    "Hono v5 is ESM only and requires Node.js with require(esm) support",
    () => {}
  );
}
