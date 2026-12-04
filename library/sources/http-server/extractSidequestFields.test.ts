import * as t from "tap";
import { extractSidequestFields } from "./extractSidequestFields";

function extract(body: string, allowedFields = ["answer"]) {
  return extractSidequestFields({
    body: Buffer.from(body),
    allowedFields,
  });
}

t.test("it extracts only allowlisted fields", async (t) => {
  t.same(
    extract("challenge=secret&answer=hello+world&extra=x", [
      "challenge",
      "answer",
    ]),
    { challenge: "secret", answer: "hello world" }
  );
  t.same(extract("challenge=secret&answer=1"), { answer: "1" });
  t.same(extract("answer=1"), { answer: "1" });
  t.same(extract(""), {});
});

t.test("it rejects duplicate fields", async (t) => {
  for (const body of [
    "challenge=secret&answer=1&answer=2",
    "challenge=secret&challenge=secret",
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
