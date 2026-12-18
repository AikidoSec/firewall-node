import * as t from "tap";
import { getWebScanEvidence } from "./getWebScanEvidence";
import { type Context } from "../../agent/Context";

function getTestContext(path: string, method: string, query = {}): Context {
  return {
    remoteAddress: "::1",
    method: method,
    url: `http://localhost:4000${path}`,
    query: query,
    headers: {},
    body: {},
    cookies: {},
    routeParams: {},
    source: "express",
    route: path,
  };
}

t.test("it returns evidence for path matches", async (t) => {
  t.same(getWebScanEvidence(getTestContext("/.git/config", "GET"), 404), [
    { location: "path", pattern: ".git" },
  ]);
  t.same(getWebScanEvidence(getTestContext("/wp-config.php", "GET"), 404), [
    { location: "path", pattern: "wp-config.php" },
  ]);
  t.same(getWebScanEvidence(getTestContext("/test/.env.bak", "GET"), 404), [
    { location: "path", pattern: ".bak" },
  ]);
  t.same(getWebScanEvidence(getTestContext("/admin.php", "GET"), 404), [
    { location: "path", pattern: ".php" },
  ]);
  t.same(getWebScanEvidence(getTestContext("/admin.php", "GET"), 200), []);
});

t.test("it returns evidence for method matches", async (t) => {
  t.same(getWebScanEvidence(getTestContext("/", "badmethod"), 405), [
    { location: "method", pattern: "BADMETHOD" },
  ]);
});

t.test("it returns evidence for the path keywords", async (t) => {
  t.same(getWebScanEvidence(getTestContext("/../secret", "GET"), 404), [
    { location: "path", pattern: ".." },
    { location: "path", pattern: "../" },
  ]);
});

t.test("it returns evidence for query matches", async (t) => {
  t.same(
    getWebScanEvidence(
      getTestContext("/search", "GET", {
        a: "SELECT COUNT(*)",
        b: "../etc/passwd",
        c: ["../x/y"],
      }),
      200
    ),
    [
      { location: "query", pattern: "SELECT COUNT(" },
      { location: "query", pattern: "../" },
    ]
  );
});

t.test("it returns evidence for every location", async (t) => {
  t.same(
    getWebScanEvidence(
      getTestContext("/wp-config.php", "BADMETHOD", { q: "../etc" }),
      404
    ),
    [
      { location: "method", pattern: "BADMETHOD" },
      { location: "path", pattern: "wp-config.php" },
      { location: "query", pattern: "../" },
    ]
  );
});

t.test("it returns no evidence for normal requests", async (t) => {
  t.same(getWebScanEvidence(getTestContext("/api/v1/users", "GET"), 200), []);
  t.same(
    getWebScanEvidence(getTestContext("/", "GET", { test: "abcd" }), 200),
    []
  );
});
