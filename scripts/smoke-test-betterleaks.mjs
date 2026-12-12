import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createRedactor } = require(
  `../library/betterleaks/betterleaks-${process.platform}-${process.arch}.node`
);
const redactor = await createRedactor("{}");
try {
  const token = "ghp_" + "aB3dE5fG7hI9jK1mN3pQ5rS7tU9vW1xY3zA5";
  assert.equal(await redactor.redactText(token), "[REDACTED]");
} finally {
  redactor.close();
}
