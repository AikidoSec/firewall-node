import * as t from "tap";
import { extractFormFields, MAX_JSON_STRING_LENGTH } from "./extractFormFields";

function extract(body: string, allowedFields = ["answer"]) {
  return extractFormFields({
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
  t.same(extract("challenge=secret"), {});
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

function extractJSON(body: string, allowedFields = ["answer"]) {
  return extractFormFields({
    body: Buffer.from(body),
    bodyType: "json",
    allowedFields,
  });
}

t.test("it extracts allowlisted string fields from JSON", async (t) => {
  t.same(
    extractJSON('{"challenge":"secret","answer":"hi","extra":"x"}', [
      "challenge",
      "answer",
    ]),
    { challenge: "secret", answer: "hi" }
  );
  t.same(extractJSON("{}"), {});
  t.same(extractJSON('{"answer":null,"other":{"answer":"x"}}'), {});
  t.same(extractJSON('{"answer":{"a":1}}'), {});
  t.same(extractJSON('{"answer":["x"]}'), {});
  t.same(extractJSON('{"nested":{"a":"}\\"{"},"answer":"ok"}'), {
    answer: "ok",
  });
});

t.test(
  "it extracts booleans and numbers from JSON without coercion",
  async (t) => {
    t.same(
      extractJSON('{"a":true,"b":false,"c":1,"d":-1.5,"e":"1","f":0}', [
        "a",
        "b",
        "c",
        "d",
        "e",
        "f",
      ]),
      { a: true, b: false, c: 1, d: -1.5, e: "1", f: 0 }
    );
  }
);

t.test("it omits unsafe or non-finite JSON numbers", async (t) => {
  t.same(
    extractJSON(
      '{"a":9007199254740991,"b":-9007199254740991,"c":9007199254740992,"d":1e999,"e":-1e999,"f":1e300}',
      ["a", "b", "c", "d", "e", "f"]
    ),
    { a: 9007199254740991, b: -9007199254740991 }
  );
});

t.test("it keeps URL-encoded values as strings", async (t) => {
  t.same(extract("answer=true"), { answer: "true" });
  t.same(extract("answer=1"), { answer: "1" });
});

t.test("it rejects invalid JSON bodies", async (t) => {
  for (const body of ["", "[]", '"answer"', "null", '{"answer":"1"']) {
    t.same(extractJSON(body), undefined, body);
  }
});

t.test("it handles __proto__ fields in JSON safely", async (t) => {
  const result = extractJSON('{"__proto__":"x","answer":"1"}', [
    "__proto__",
    "answer",
  ]);
  t.equal(Object.getPrototypeOf(result), null);
  t.same(Object.keys(result ?? {}), ["__proto__", "answer"]);
});

t.test(
  "it uses the last value for duplicate JSON keys like the app",
  async (t) => {
    t.same(extractJSON('{"answer":"1","answer":"2"}'), { answer: "2" });
  }
);

t.test("it enforces a string size limit for JSON", async (t) => {
  const ok = "a".repeat(MAX_JSON_STRING_LENGTH);
  t.same(extractJSON(JSON.stringify({ answer: ok })), { answer: ok });
  t.same(extractJSON(JSON.stringify({ answer: ok + "a" })), undefined);
  t.same(extractJSON(JSON.stringify({ answer: "x", big: ok + "a" })), {
    answer: "x",
  });
});

t.test("it ignores inherited properties in JSON", async (t) => {
  t.same(extractJSON('{"answer":"1"}', ["toString", "constructor", "answer"]), {
    answer: "1",
  });
});
