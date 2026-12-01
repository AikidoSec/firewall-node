import * as t from "tap";
import { parseSidequestResponse } from "./parseSidequestResponse";

t.test("it parses a decoy", async (t) => {
  t.same(
    parseSidequestResponse({
      kind: "decoy",
      status: 200,
      headers: { "Content-Type": "text/plain" },
      bodyBase64: "dGVzdA==",
    }),
    {
      kind: "decoy",
      status: 200,
      headers: { "Content-Type": "text/plain" },
      bodyBase64: "dGVzdA==",
    }
  );
  t.same(parseSidequestResponse({ kind: "decoy", status: 404 }), {
    kind: "decoy",
    status: 404,
    headers: {},
    bodyBase64: undefined,
  });
  t.same(
    parseSidequestResponse({
      kind: "decoy",
      status: 302,
      headers: { Location: "/backups/backup-index.html" },
    })?.kind,
    "decoy"
  );
});

t.test("it rejects invalid decoys", async (t) => {
  const invalid: unknown[] = [
    undefined,
    null,
    "decoy",
    [],
    { kind: "unknown" },
    { kind: "decoy" },
    { kind: "decoy", status: 99 },
    { kind: "decoy", status: 600 },
    { kind: "decoy", status: 200.5 },
    { kind: "decoy", status: "200" },
    { kind: "decoy", status: 200, bodyBase64: 1 },
    { kind: "decoy", status: 204, bodyBase64: "dGVzdA==" },
    { kind: "decoy", status: 200, headers: [] },
    { kind: "decoy", status: 200, headers: { "Set-Cookie": "a=b" } },
    { kind: "decoy", status: 200, headers: { "Content-Type": 1 } },
    { kind: "decoy", status: 200, headers: { "Content-Type": "a\r\nb: c" } },
    { kind: "decoy", status: 302, headers: { Location: "https://evil.com" } },
    { kind: "decoy", status: 302, headers: { Location: "//evil.com" } },
    { kind: "decoy", status: 302, headers: { Location: "/\\evil.com" } },
    { kind: "decoy", status: 302, headers: { Location: "relative" } },
  ];

  for (const value of invalid) {
    t.same(parseSidequestResponse(value), undefined, JSON.stringify(value));
  }
});

t.test("it parses a form", async (t) => {
  const challengeHash = "a".repeat(64);
  t.same(
    parseSidequestResponse({
      kind: "form",
      continuationId: "id",
      challengeHash,
      bodyFields: ["answer"],
    }),
    {
      kind: "form",
      continuationId: "id",
      challengeHash,
      bodyFields: ["answer"],
    }
  );

  const invalid: unknown[] = [
    { kind: "form" },
    { kind: "form", continuationId: "", challengeHash, bodyFields: [] },
    {
      kind: "form",
      continuationId: "id",
      challengeHash: "xyz",
      bodyFields: [],
    },
    { kind: "form", continuationId: "id", challengeHash, bodyFields: "answer" },
    { kind: "form", continuationId: "id", challengeHash, bodyFields: [1] },
  ];
  for (const value of invalid) {
    t.same(parseSidequestResponse(value), undefined, JSON.stringify(value));
  }
});
