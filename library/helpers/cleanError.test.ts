import * as t from "tap";
import { cleanError } from "./cleanError";
import { isZenError } from "./zenError";

// @esm-tests-skip - Different directory structure (not inside lib dir)

t.test("it works", async () => {
  const error = new Error("test");
  t.same(error.message, "test");
  t.same(error.name, "Error");
  t.same(error.stack!.includes("cleanError.test.ts"), true);

  const cleaned = cleanError(new Error("test"));
  t.same(cleaned.message, "test");
  t.same(cleaned.name, "Error");
  t.same(cleaned.stack!.includes("cleanError.test.ts"), false);

  const cleaned2 = cleanError(new TypeError("test2"));
  t.same(cleaned2.message, "test2");
  t.same(cleaned2.name, "TypeError");
  t.same(cleaned2.stack!.includes("cleanError.test.ts"), false);
});

t.test("it marks errors as thrown by Zen", async () => {
  const error = new Error("test");
  t.same(isZenError(error), false);

  const cleaned = cleanError(error);
  t.same(cleaned, error);
  t.same(isZenError(cleaned), true);
  t.same(isZenError(new Error("test")), false);
  t.same(isZenError("test"), false);
  t.same(isZenError(undefined), false);
  t.same(isZenError(null), false);
});
