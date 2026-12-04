import { createHash } from "node:crypto";
import * as t from "tap";
import { extractSidequestFields } from "./extractSidequestFields";

const challengeHash = createHash("sha256").update("secret").digest("hex");

function extract(body: string, allowedFields = ["answer"]) {
  return extractSidequestFields({
    body: Buffer.from(body),
    challengeHash,
    allowedFields,
  });
}

t.test(
  "it extracts only allowlisted fields and never forwards the challenge",
  async (t) => {
    t.same(
      extract("challenge=secret&answer=hello+world&extra=x", [
        "challenge",
        "answer",
      ]),
      { answer: "hello world" }
    );
    t.same(extract("challenge=secret"), {});
  }
);

t.test("it rejects invalid challenges and duplicate fields", async (t) => {
  for (const body of [
    "challenge=wrong&answer=1",
    "answer=1",
    "challenge=&answer=1",
    "challenge=secret&answer=1&answer=2",
    "challenge=secret&challenge=secret",
    "",
  ]) {
    t.same(extract(body), undefined, body);
  }
});

t.test("it handles __proto__ fields safely", async (t) => {
  const result = extract("challenge=secret&__proto__=x&answer=1", [
    "__proto__",
    "answer",
  ]);
  t.equal(Object.getPrototypeOf(result), null);
  t.same(Object.keys(result ?? {}), ["__proto__", "answer"]);
});
