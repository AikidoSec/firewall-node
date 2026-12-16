import * as t from "tap";
import { buildPathToPayload, getPathsToPayload } from "./attackPath";

function get(payload: string, input: unknown, matchCount?: number) {
  return getPathsToPayload(payload, input, matchCount).map(buildPathToPayload);
}

t.test("it throws error if max matches is less than 1", async (t) => {
  t.throws(() => get("payload", {}, 0));
  t.throws(() => get("payload", {}, -1));
});

t.test("it gets paths to payload", async (t) => {
  const testObj1 = {
    a: {
      b: {
        c: "payload",
      },
    },
    d: [12, "test", "payload"],
  };

  t.same(get("payload", testObj1), [".a.b.c"]);
  t.same(get("payload", testObj1, 2), [".a.b.c", ".d.[2]"]);
  t.same(get("test", testObj1), [".d.[1]"]);
  t.same(get("notfound", testObj1), []);

  t.same(get("payload", "payload"), ["."]);
  t.same(get("test", "payload"), []);

  t.same(get("", undefined), []);
  t.same(get("", null), []);
  t.same(
    get("", () => {}),
    []
  );

  t.same(
    get(
      "string",
      ["string", 1, true, null, undefined, { test: "test" }, "string"],
      2
    ),
    [".[0]", ".[6]"]
  );

  // Concatenates array values
  t.same(get("test,test2", ["test", "test2"]), ["."]);
  t.same(get("test,test2", { test: { x: ["test", "test2"] } }), [".test.x"]);
});

t.test("it works with jwt", async (t) => {
  const testObj2 = {
    a: {
      x: ["test", "notfoundx"],
      b: {
        c: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.uG3R-hTeSn-DUddaexdXHw4pvXwKdyxqsD2k0BZrbd4",
      },
    },
  };

  t.same(get("John Doe", testObj2), [".a.b.c<jwt>.name"]);
  t.same(get("1234567890", testObj2), [".a.b.c<jwt>.sub"]);
  t.same(get("notfound", testObj2), []);
});

t.test("set max count", async (t) => {
  const testArr = Array.from({ length: 20 }, () => "test");

  t.same(get("test", testArr, 5), [".[0]", ".[1]", ".[2]", ".[3]", ".[4]"]);
});

t.test("respects max depth and array length", async (t) => {
  const generateTestObjectWithDepth = (depth: number): object | string => {
    if (depth === 0) {
      return "testValue";
    }

    const obj = {
      prop: generateTestObjectWithDepth(depth - 1),
    };

    return obj;
  };

  t.same(get("testValue", generateTestObjectWithDepth(100)), []);
  t.same(get("testValue", generateTestObjectWithDepth(31)), []);
  t.same(get("testValue", generateTestObjectWithDepth(30)), [
    ".prop".repeat(30),
  ]);

  const testArr = Array.from({ length: 150 }, (_, i) => i.toString());

  t.same(get("50", testArr), [".[50]"]);
  t.same(get("99", testArr), [".[99]"]);
  t.same(get("100", testArr), [".[100]"]);
  t.same(get("101", testArr), []);
});

t.test("first item in array", async (t) => {
  t.same(get("id = 1", ["id = 1"]), [".[0]"]);
});

t.test("deeply nested arrays do not cause a stack overflow", async (t) => {
  // Build a deep pure-array structure: [[[...["payload"]...]]]
  let nested: unknown = ["payload"];
  for (let i = 0; i < 15000; i++) {
    nested = [nested];
  }

  get("payload", nested);
  // Payload is beyond MAX_DEPTH so it should not be found
  t.same(get("payload", nested), []);
});

t.test(
  "array join on deeply nested array does not cause a stack overflow",
  async (t) => {
    let deepNested: unknown = ["x"];
    for (let i = 0; i < 15000; i++) {
      deepNested = [deepNested, "y"];
    }

    // Place the nested array before the attack payload key so join() is called first.
    const obj = { nested: deepNested, payload: "SELECT 1" };

    get("SELECT 1", obj);
    t.same(get("SELECT 1", obj), [".payload"]);
  }
);

t.test("it checks max matches when iterating over object props", async (t) => {
  const testObj = {
    a: ["test"],
    b: ["test"],
    c: ["test"],
  };

  t.same(get("test", testObj, 1), [".a.[0]"]);
  t.same(get("test", testObj, 2), [".a.[0]", ".b.[0]"]);
  t.same(get("test", testObj, 3), [".a.[0]", ".b.[0]", ".c.[0]"]);
});

t.test("it finds the payload when it is an object key", async (t) => {
  t.same(get("payload", { payload: "value" }), [".payload"]);
  t.same(get("PAYLOAD", { payload: "value" }), [".payload"]);
  t.same(get("payload", { a: { b: { payload: 1 } } }), [".a.b.payload"]);
  t.same(get("payload", { a: [{ payload: 1 }] }), [".a.[0].payload"]);
  t.same(get("payload", { payload: "payload" }), [".payload"]);
  t.same(
    get("payload", { payload: 1, other: { payload: 2 }, c: "payload" }, 3),
    [".payload", ".other.payload", ".c"]
  );
  t.same(get("notfound", { payload: "value" }), []);
});
