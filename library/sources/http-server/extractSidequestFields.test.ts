import { createHash } from "node:crypto";
import * as t from "tap";
import { extractSidequestFields } from "./extractSidequestFields";

const challengeHash = createHash("sha256").update("secret").digest("hex");

function extract(
  body: string,
  contentType: string | undefined,
  overrides: { maxBodySizeBytes?: number; allowedFields?: string[] } = {}
) {
  return extractSidequestFields({
    body: Buffer.from(body),
    contentType,
    maxBodySizeBytes: overrides.maxBodySizeBytes ?? 4096,
    challengeHash,
    allowedFields: overrides.allowedFields ?? ["answer"],
  });
}

const form = "application/x-www-form-urlencoded";

t.test("it extracts allowlisted url-encoded fields", async (t) => {
  t.same(extract("challenge=secret&answer=42&extra=x", form), {
    answer: "42",
  });
  t.same(
    extract(
      "challenge=secret&answer=42",
      "Application/X-WWW-Form-Urlencoded; charset=utf-8"
    ),
    { answer: "42" }
  );
  t.same(extract("challenge=secret", form), {});
});

t.test("it extracts allowlisted JSON fields", async (t) => {
  t.same(
    extract(
      JSON.stringify({ challenge: "secret", answer: "42", n: 1, extra: "x" }),
      "application/json"
    ),
    { answer: "42" }
  );
  t.same(
    extract(
      JSON.stringify({ challenge: "secret", answer: 42 }),
      "application/json"
    ),
    {}
  );
  t.same(
    extract(
      '{"challenge":"secret","nested":{"answer":"1"},"answer":"ok"}',
      "application/json"
    ),
    { answer: "ok" }
  );
});

t.test("it never forwards the challenge", async (t) => {
  t.same(
    extract("challenge=secret&answer=1", form, {
      allowedFields: ["challenge", "answer"],
    }),
    { answer: "1" }
  );
});

t.test("it rejects ambiguous, invalid or unsupported bodies", async (t) => {
  t.same(extract("challenge=wrong&answer=1", form), undefined);
  t.same(extract("answer=1", form), undefined);
  t.same(extract("challenge=&answer=1", form), undefined);
  t.same(extract("challenge=secret&answer=1&answer=2", form), undefined);
  t.same(extract("challenge=secret&challenge=secret", form), undefined);
  t.same(extract('{"challenge":"secret"', "application/json"), undefined);
  t.same(extract('["challenge"]', "application/json"), undefined);
  t.same(extract('{"challenge":1}', "application/json"), undefined);
  t.same(extract("challenge=secret", "text/plain"), undefined);
  t.same(extract("challenge=secret", undefined), undefined);
  t.same(extract("", form), undefined);
  t.same(
    extract("challenge=secret&answer=1", form, { maxBodySizeBytes: 5 }),
    undefined
  );
});

t.test("it handles __proto__ fields safely", async (t) => {
  const result = extract("challenge=secret&__proto__=x&answer=1", form, {
    allowedFields: ["__proto__", "answer"],
  });
  t.equal(Object.getPrototypeOf(result), null);
  t.same(Object.keys(result ?? {}), ["__proto__", "answer"]);
});
