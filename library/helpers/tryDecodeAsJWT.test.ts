import * as t from "tap";
import { tryDecodeAsJWT } from "./tryDecodeAsJWT";

t.test("it returns undefined for empty string", async () => {
  t.same(tryDecodeAsJWT(""), { jwt: false });
});

t.test("it returns undefined for invalid JWT", async () => {
  t.same(tryDecodeAsJWT("invalid"), { jwt: false });
  t.same(tryDecodeAsJWT("invalid.invalid"), { jwt: false });
  t.same(tryDecodeAsJWT("invalid.invalid.invalid"), { jwt: false });
  t.same(tryDecodeAsJWT("invalid.invalid.invalid.invalid"), { jwt: false });
});

t.test("it returns payload for invalid JWT", async () => {
  // According to the JWT spec, the payload is not valid, but we'll extract the payload anyway

  // e30= is a base64 encoded string of '{}'
  t.same(tryDecodeAsJWT("/;ping%20localhost---;.e30=."), {
    jwt: true,
    object: {},
  });

  // W10= is a base64 encoded string of '[]'
  t.same(tryDecodeAsJWT("/;ping%20localhost---;.W10=."), {
    jwt: true,
    object: [],
  });
});

t.test(
  "it returns false if the payload is not a JSON object or array",
  async () => {
    t.same(tryDecodeAsJWT("invalid.aGVsbG8gd29ybGQ=.invalid"), { jwt: false });
    t.same(tryDecodeAsJWT("invalid.ImFiYyI=.invalidinvalidinvalid"), {
      jwt: false,
    });
    t.same(tryDecodeAsJWT("invalid.e3tub3Rqc29u.invalidinvalidinv"), {
      jwt: false,
    });
    t.same(tryDecodeAsJWT("invalidinvalidinvalid..invalidinvalid"), {
      jwt: false,
    });
  }
);

function jwtWithPayload(payload: string, encoding: "base64" | "base64url") {
  return `header-header-header.${Buffer.from(payload).toString(encoding)}.signature`;
}

t.test("it extracts objects and arrays (base64 and base64url)", async () => {
  for (const encoding of ["base64", "base64url"] as const) {
    t.same(tryDecodeAsJWT(jwtWithPayload('{"a":["b",{"c":"d"}]}', encoding)), {
      jwt: true,
      object: { a: ["b", { c: "d" }] },
    });
    t.same(tryDecodeAsJWT(jwtWithPayload('["a",{"b":"c"}]', encoding)), {
      jwt: true,
      object: ["a", { b: "c" }],
    });
  }
});

t.test(
  "it returns false for payloads sharing the first base64 character with { and [",
  async () => {
    for (const payload of ["xyz", "yyyy", "zzzz", "Xyz", "Yyyy", "Zzzz"]) {
      t.same(tryDecodeAsJWT(jwtWithPayload(payload, "base64url")), {
        jwt: false,
      });
    }
  }
);

t.test("it returns false for non-container JSON and whitespace", async () => {
  for (const payload of [
    '"abc"',
    "123",
    "true",
    "null",
    ' {"a":"b"}',
    "\n[]",
  ]) {
    t.same(tryDecodeAsJWT(jwtWithPayload(payload, "base64url")), {
      jwt: false,
    });
  }
});

t.test("it returns the decoded JWT for valid JWT", async () => {
  t.same(
    tryDecodeAsJWT(
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwidXNlcm5hbWUiOnsiJG5lIjpudWxsfSwiaWF0IjoxNTE2MjM5MDIyfQ._jhGJw9WzB6gHKPSozTFHDo9NOHs3CNOlvJ8rWy6VrQ"
    ),
    {
      jwt: true,
      object: {
        sub: "1234567890",
        username: {
          $ne: null,
        },
        iat: 1516239022,
      },
    }
  );
});

t.test(
  "it returns the decoded JWT for valid JWT with bearer prefix",
  async () => {
    t.same(
      tryDecodeAsJWT(
        "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwidXNlcm5hbWUiOnsiJG5lIjpudWxsfSwiaWF0IjoxNTE2MjM5MDIyfQ._jhGJw9WzB6gHKPSozTFHDo9NOHs3CNOlvJ8rWy6VrQ"
      ),
      {
        jwt: true,
        object: {
          sub: "1234567890",
          username: {
            $ne: null,
          },
          iat: 1516239022,
        },
      }
    );
  }
);

t.test("it ignores jwts shorter than possible", async (t) => {
  t.same(tryDecodeAsJWT("a.a.a"), { jwt: false });
  t.same(tryDecodeAsJWT("aaaaaaaa.eyJhIjoxfQ==.aaa"), { jwt: false });
  t.same(tryDecodeAsJWT("aaaaaaaa.eyJhIjoxfQ==.aaaaaaaaa"), {
    jwt: true,
    object: { a: 1 },
  });
});

t.test("invalid json", async (t) => {
  t.same(tryDecodeAsJWT("aaaaaaaa.einvalidyJhIjoxfQ==.aaaa"), {
    jwt: false,
  });
});
