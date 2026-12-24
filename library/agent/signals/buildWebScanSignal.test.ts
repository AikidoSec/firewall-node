import * as t from "tap";
import type { Context } from "../Context";
import { buildWebScanSignal } from "./buildWebScanSignal";

const context: Context = {
  url: "http://localhost/.git/config?token=secret",
  method: "GET",
  query: { token: "secret" },
  headers: { "user-agent": "agent", cookie: "a=b" },
  routeParams: {},
  remoteAddress: "1.2.3.4",
  body: undefined,
  cookies: { a: "b" },
  source: "express",
  route: "/.git/config",
};

const evidence = [{ location: "path" as const, pattern: ".git" }];

t.test("it builds a signal", async (t) => {
  const signal = buildWebScanSignal(context, 404, evidence);
  t.match(signal, {
    type: "web_scan",
    request: {
      ipAddress: "1.2.3.4",
      method: "GET",
      userAgent: "agent",
      source: "express",
      route: "/.git/config",
    },
    metadata: { path: "/.git/config", statusCode: "404", evidence },
  });
  t.notMatch(JSON.stringify(signal), /secret/);
});

t.test("it deduplicates evidence", async (t) => {
  const signal = buildWebScanSignal(context, 404, [...evidence, ...evidence]);
  t.same(signal?.metadata.evidence, evidence);
});

t.test("it limits the path length", async (t) => {
  const signal = buildWebScanSignal(
    { ...context, route: "/" + "a".repeat(5000) },
    404,
    evidence
  );
  t.same(signal?.metadata.path.length, 2048);
});

t.test("it skips invalid input", async (t) => {
  t.same(buildWebScanSignal(context, 404, []), undefined);
  t.same(buildWebScanSignal(context, 99, evidence), undefined);
  t.same(buildWebScanSignal(context, 600, evidence), undefined);
  t.same(buildWebScanSignal(context, NaN, evidence), undefined);
  t.same(
    buildWebScanSignal({ ...context, remoteAddress: undefined }, 404, evidence),
    undefined
  );
  t.same(
    buildWebScanSignal({ ...context, route: undefined }, 404, evidence),
    undefined
  );
});
