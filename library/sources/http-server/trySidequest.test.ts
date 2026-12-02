import { createHash } from "node:crypto";
import type { ClientRequest, IncomingHttpHeaders } from "node:http";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import * as t from "tap";
import { Token } from "../../agent/api/Token";
import { ReportingAPIForTesting } from "../../agent/api/ReportingAPIForTesting";
import { createTestAgent } from "../../helpers/createTestAgent";
import { SidequestAPINodeHTTP } from "../../agent/sidequest/SidequestAPINodeHTTP";
import { HTTPServer } from "../HTTPServer";

t.setTimeout(30 * 1000);

const challengeHash = createHash("sha256").update("secret").digest("hex");
const decoy = (extra: object = {}) => ({
  kind: "decoy",
  status: 200,
  headers: { "Content-Type": "text/plain", "Cache-Control": "public" },
  bodyBase64: Buffer.from("decoy").toString("base64"),
  ...extra,
});

const CLOUD_PORT = 3399;
process.env.AIKIDO_ENDPOINT = `http://127.0.0.1:${CLOUD_PORT}/`;

const agent = createTestAgent({
  token: new Token("123"),
  sidequestAPI: new SidequestAPINodeHTTP(),
  api: new ReportingAPIForTesting({
    success: true,
    configUpdatedAt: 0,
    allowedIPAddresses: [],
    blockedUserIds: [],
    excludedUserIdsFromRateLimiting: [],
    endpoints: [
      {
        route: "/protection-off",
        method: "*",
        forceProtectionOff: true,
        allowedIPAddresses: [],
        rateLimiting: { enabled: false, maxRequests: 0, windowSizeInMS: 0 },
      },
    ],
    heartbeatIntervalInMS: 10 * 60 * 1000,
  }),
});

agent.start([new HTTPServer()]);

const http = require("http") as typeof import("http");

const cloud = {
  lookups: [] as any[],
  submissions: [] as any[],
  lookup: (_: any): unknown => undefined,
  submit: (_: any): unknown => undefined,
  lookupDelayMs: 0,
};

function readJSON(req: import("http").IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(JSON.parse(data)));
  });
}

const cloudServer = http.createServer(async (req, res) => {
  const reply = (value: unknown) => {
    if (value === undefined) {
      res.statusCode = 204;
      res.end();
      return;
    }
    res.end(JSON.stringify(value));
  };

  if (req.url === "/api/runtime/sidequest/config") {
    return reply({
      updatedAt: 1796040000000,
      enabled: true,
      sidequestIPs: ["::1"],
      responseTimeoutMs: 300,
      maxBodySizeBytes: 64,
    });
  }
  if (req.url === "/api/runtime/sidequest/response") {
    const payload = await readJSON(req);
    cloud.lookups.push({ payload, headers: req.headers });
    if (cloud.lookupDelayMs) {
      await new Promise((r) => setTimeout(r, cloud.lookupDelayMs));
    }
    return reply(cloud.lookup(payload));
  }
  if (req.url === "/api/runtime/sidequest/submit") {
    const payload = await readJSON(req);
    cloud.submissions.push(payload);
    return reply(cloud.submit(payload));
  }
  res.statusCode = 404;
  res.end();
});

t.before(async () => {
  await new Promise<void>((resolve) =>
    cloudServer.listen(CLOUD_PORT, "127.0.0.1", resolve)
  );
});

t.teardown(() => cloudServer.close());

let appCalls: { method?: string; url?: string; body: string }[] = [];
let onAppStart: (() => void) | undefined;
let server: import("http").Server;
let port = 0;

t.before(async () => {
  server = (require("http") as typeof import("http")).createServer(
    async (req, res) => {
      onAppStart?.();
      const body = await text(
        typeof Readable.toWeb === "function" ? Readable.toWeb(req) : req
      );
      appCalls.push({ method: req.method, url: req.url, body });
      res.statusCode = 201;
      res.end("app");
    }
  );
  await new Promise<void>((resolve) => server.listen(0, "::1", resolve));
  port = (server.address() as any).port;
  for (let i = 0; i < 100 && !agent.getSidequest(); i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  await agent.getSidequest()?.refresh();
});

t.teardown(() => server?.close());

t.beforeEach(() => {
  appCalls = [];
  onAppStart = undefined;
  cloud.lookups = [];
  cloud.submissions = [];
  cloud.lookup = () => undefined;
  cloud.submit = () => undefined;
  cloud.lookupDelayMs = 0;
});

function send(
  path: string,
  {
    method = "GET",
    headers = {},
    body,
  }: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | ((req: ClientRequest) => void);
  } = {}
): Promise<{ status: number; body: string; headers: IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "::1", port, path, method, headers, agent: false },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode!, body: data, headers: res.headers })
        );
      }
    );
    req.on("error", reject);
    req.setTimeout(3000, () =>
      req.destroy(new Error("Test request timed out"))
    );
    if (typeof body === "function") {
      body(req);
    } else {
      req.end(body);
    }
  });
}

t.test("it serves a decoy instead of calling the app", async (t) => {
  cloud.lookup = () =>
    decoy({
      headers: {
        "Content-Type": "text/plain",
        "Cache-Control": "public",
        "X-Decoy": "backup",
        "Content-Length": "1",
        "Transfer-Encoding": "chunked",
      },
    });
  const res = await send("/Some%2Fpath/?q=1#frag");
  t.equal(res.status, 200);
  t.equal(res.body, "decoy");
  t.equal(res.headers["cache-control"], "no-store");
  t.equal(res.headers["content-type"], "text/plain");
  t.equal(res.headers["x-decoy"], "backup");
  t.equal(res.headers["content-length"], "5");
  t.notOk("transfer-encoding" in res.headers);
  t.same(appCalls, []);
  t.equal(cloud.lookups[0].payload.path, "/Some%2Fpath/");
  t.equal(cloud.lookups[0].payload.method, "GET");
  t.match(
    cloud.lookups[0].payload.ipAddress,
    /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/
  );
  t.equal(cloud.lookups[0].headers.authorization, "123");
  t.notOk("body" in cloud.lookups[0].payload);
});

t.test("it omits the body for HEAD", async (t) => {
  cloud.lookup = () => decoy();
  const res = await send("/x", { method: "HEAD" });
  t.equal(res.status, 200);
  t.equal(res.body, "");
});

t.test("it calls the app on a miss", async (t) => {
  const res = await send("/x");
  t.equal(res.status, 201);
  t.equal(res.body, "app");
  t.equal(appCalls.length, 1);
});

t.test("it does not look up unsupported methods", async (t) => {
  cloud.lookup = () => decoy();
  const res = await send("/x", { method: "PUT", body: "a" });
  t.equal(res.status, 201);
  t.equal(cloud.lookups.length, 0);
});

t.test("it skips requests it must not intercept", async (t) => {
  cloud.lookup = () => decoy();
  const skipped: Record<string, string>[] = [
    { Range: "bytes=0-1" },
    { "If-None-Match": "abc" },
    { "If-Modified-Since": "Wed, 21 Oct 2015 07:28:00 GMT" },
  ];
  for (const headers of skipped) {
    t.equal((await send("/x", { headers })).status, 201);
  }
  t.equal((await send("/protection-off")).status, 201);
  t.equal(cloud.lookups.length, 0);
});

t.test("it falls back to the app on an invalid decoy", async (t) => {
  cloud.lookup = () =>
    decoy({ headers: { "X-Decoy": "backup", "Content-Type": "\u0001" } });
  const res = await send("/x");
  t.equal(res.status, 201);
  t.notOk("x-decoy" in res.headers);
  cloud.lookup = () => decoy({ status: 99 });
  t.equal((await send("/x")).status, 201);
  cloud.lookup = () => ({ kind: "form" });
  t.equal((await send("/x")).status, 201);
});

t.test("it falls back to the app on a timeout", async (t) => {
  cloud.lookup = () => decoy();
  cloud.lookupDelayMs = 1500;
  const res = await send("/x");
  t.equal(res.status, 201);
  t.equal(appCalls.length, 1);
});

const formResponse = {
  kind: "form",
  continuationId: "cont-1",
  challengeHash,
  bodyFields: ["answer"],
};
const formHeaders = { "Content-Type": "application/x-www-form-urlencoded" };

t.test(
  "it looks up POST decoys without applying form body limits",
  async (t) => {
    const body = JSON.stringify({ value: "x".repeat(100) });
    cloud.lookup = () => decoy();
    const res = await send("/x", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(body.length),
      },
      body,
    });
    t.equal(res.body, "decoy");
    t.same(appCalls, []);
  }
);

t.test("it submits form fields for POST continuations", async (t) => {
  cloud.lookup = () => formResponse;
  cloud.submit = () =>
    decoy({ bodyBase64: Buffer.from("archive").toString("base64") });

  const res = await send("/verify/", {
    method: "POST",
    headers: {
      "Content-Type": "Application/X-WWW-Form-Urlencoded; charset=utf-8",
    },
    body: "challenge=secret&answer=42&password=hunter2",
  });
  t.equal(res.body, "archive");
  t.same(cloud.submissions, [
    {
      ipAddress: cloud.lookups[0].payload.ipAddress,
      continuationId: "cont-1",
      bodyFields: { answer: "42" },
    },
  ]);
  t.same(appCalls, []);
  t.notOk("bodyFields" in cloud.lookups[0].payload);
});

t.test("it preserves the body for the app on fallthrough", async (t) => {
  cloud.lookup = () => formResponse;

  let body = "challenge=wrong&answer=42";
  let res = await send("/verify/", {
    method: "POST",
    headers: formHeaders,
    body,
  });
  t.equal(res.status, 201);
  t.equal(appCalls[0].body, body);

  body = "challenge=secret&answer=42";
  res = await send("/verify/", { method: "POST", headers: formHeaders, body });
  t.equal(res.status, 201);
  t.equal(appCalls[1].body, body);
  t.equal(cloud.submissions.length, 1);

  body = "challenge=secret&answer=" + "x".repeat(200);
  res = await send("/verify/", {
    method: "POST",
    headers: { ...formHeaders, "Transfer-Encoding": "chunked" },
    body,
  });
  t.equal(res.status, 201);
  t.equal(appCalls[2].body, body);
  t.equal(cloud.submissions.length, 1);

  body = JSON.stringify({ challenge: "secret", answer: "42" });
  res = await send("/verify/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  t.equal(res.status, 201);
  t.equal(appCalls[3].body, body);
  t.equal(cloud.submissions.length, 1);
});

t.test(
  "it restores the prefix when reading a continuation times out",
  async (t) => {
    cloud.lookup = () => formResponse;
    const res = await send("/verify/", {
      method: "POST",
      headers: formHeaders,
      body(req) {
        onAppStart = () => req.end("&answer=42");
        req.write("challenge=secret");
      },
    });
    t.equal(res.status, 201);
    t.equal(appCalls[0]?.body, "challenge=secret&answer=42");
    t.same(cloud.submissions, []);
  }
);

t.test("it does not submit forms for GET", async (t) => {
  cloud.lookup = () => formResponse;
  t.equal((await send("/verify/")).status, 201);
  t.equal(cloud.submissions.length, 0);
});

t.test("it does not count decoys as requests", async (t) => {
  cloud.lookup = () => decoy();
  await send("/decoy-only");
  await new Promise((r) => setTimeout(r, 50));
  t.notOk(
    agent
      .getRoutes()
      .asArray()
      .some((route) => route.path === "/decoy-only")
  );
});
