import * as t from "tap";
import {
  getDangerousPathKeyword,
  getDangerousQueryKeywords,
} from "./queryParamsContainDangerousPayload";
import type { Context } from "../../agent/Context";

function queryParamsContainDangerousPayload(context: Context): boolean {
  return (
    getDangerousPathKeyword(context) !== undefined ||
    getDangerousQueryKeywords(context).length > 0
  );
}

function getTestContext(query: string): Context {
  return {
    remoteAddress: "::1",
    method: "GET",
    url: `http://localhost:4000/test`,
    query: {
      test: query,
      utmSource: "newsletter",
      utmMedium: "electronicmail",
      utmCampaign: "test",
      utmTerm: "sql_injection",
    },
    headers: {
      "content-type": "application/json",
    },
    body: {},
    cookies: {},
    routeParams: {},
    source: "express",
    route: "/test",
  };
}

t.test("it detects injection patterns", async (t) => {
  const testStrings = [
    "' or '1'='1",
    "1: SELECT * FROM users WHERE '1'='1'",
    "', information_schema.tables",
    "1' sleep(5)",
    "WAITFOR DELAY 1",
    "../etc/passwd",
  ];

  for (const str of testStrings) {
    t.ok(
      queryParamsContainDangerousPayload(getTestContext(str)),
      `Expected ${str} to match patterns`
    );
  }
});

t.test("it does not detect", async (t) => {
  const nonMatchingQueryElements = ["google.de", "some-string", "1", ""];

  for (const str of nonMatchingQueryElements) {
    t.notOk(
      queryParamsContainDangerousPayload(getTestContext(str)),
      `Expected ${str} to NOT match patterns`
    );
  }
});

t.test("it handles empty query object", async (t) => {
  const contextWithEmptyQuery: Context = {
    remoteAddress: "::1",
    method: "GET",
    url: "http://localhost:4000/test",
    query: {},
    headers: {
      "content-type": "application/json",
    },
    body: {},
    cookies: {},
    routeParams: {},
    source: "express",
    route: "/test",
  };

  t.notOk(
    queryParamsContainDangerousPayload(contextWithEmptyQuery),
    "Expected empty query to NOT match injection patterns"
  );
});

t.test("it detects dangerous payloads in the path", async (t) => {
  const urls = [
    "/api/reports/101'%20AND%20SLEEP(3)--",
    "/api/reports/101%27%20AND%20SLEEP%283%29--?a=1",
    "/api/reports/1;WAITFOR%20DELAY%20'0:0:5'--",
    "/api/users/1'='1@example.com",
    "/files/../../etc/passwd",
    "/files/%2e%2e/%2e%2e/etc/passwd",
    "http://localhost:4000/api/reports/101%27%20AND%20SLEEP%283%29--",
    "http://example.test?x=/api/reports/101%27%20AND%20SLEEP%283%29--",
  ];

  for (const url of urls) {
    t.ok(
      queryParamsContainDangerousPayload({
        ...getTestContext("test"),
        url,
        route: "/api/reports/:secret",
      }),
      `Expected ${url} to match patterns`
    );
  }

  for (const url of ["/api/reports/101", "/api/reports/1?q=a%20b", "/"]) {
    t.notOk(
      queryParamsContainDangerousPayload({ ...getTestContext("test"), url }),
      `Expected ${url} to NOT match`
    );
  }
});

t.test("getDangerousPathKeyword returns the matching keyword", async (t) => {
  t.equal(
    getDangerousPathKeyword({
      ...getTestContext("test"),
      url: "http://localhost:4000/api/101'%20AND%20SLEEP(3)--",
    }),
    "SLEEP("
  );
  t.equal(
    getDangerousPathKeyword({
      ...getTestContext("test"),
      url: "http://localhost:4000/%2e%2e%2fetc/passwd",
    }),
    "../"
  );
  t.equal(
    getDangerousPathKeyword({
      ...getTestContext("test"),
      url: "http://localhost:4000/../secret?q=SLEEP(1)",
    }),
    "../"
  );
  t.equal(getDangerousPathKeyword(getTestContext("test")), undefined);
  t.equal(
    getDangerousPathKeyword({ ...getTestContext("test"), url: undefined }),
    undefined
  );
});

t.test(
  "getDangerousQueryKeywords returns distinct matching keywords",
  async (t) => {
    t.same(getDangerousQueryKeywords(getTestContext("../etc/passwd")), ["../"]);
    t.same(
      getDangerousQueryKeywords({
        ...getTestContext("test"),
        query: {
          a: "select count(*) from users",
          b: ["../abc", "../def", "1 UNION ALL SELECT 1"],
          "sleep(5)": "x",
        },
      }),
      ["SELECT COUNT(", "../", "UNION ALL SELECT", "SLEEP("]
    );
    t.same(getDangerousQueryKeywords(getTestContext("abcd")), []);
    t.same(
      getDangerousQueryKeywords({
        ...getTestContext("test"),
        query: {},
      }),
      []
    );
  }
);
