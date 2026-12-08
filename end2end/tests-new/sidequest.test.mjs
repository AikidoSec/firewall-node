import { deepEqual, equal } from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const testServerUrl = "http://localhost:5874";
const IP = "127.0.0.1";
const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
const DECOY_PATH = "/test%2Fdecoy";
const FORM_PATH = "/test-form";
const FORM_MISS_PATH = "/test-form-miss";
const DISABLED_PATH = "/test-protection-off";
const TIMEOUT_PATH = "/test-timeout";
const formResponse = {
  kind: "form",
  continuationId: "test-continuation",
  bodyFields: ["field", "challenge"],
};

function decoy(body, headers = {}) {
  return {
    kind: "decoy",
    status: 200,
    headers: { "Content-Type": "text/plain", ...headers },
    bodyBase64: Buffer.from(body).toString("base64"),
  };
}

async function startApp(
  t,
  { responseTimeoutMs = 300, maxInflightRequests = 100 } = {}
) {
  const created = await fetch(`${testServerUrl}/api/runtime/apps`, {
    method: "POST",
    signal: AbortSignal.timeout(2000),
  });
  equal(created.status, 200);
  const { token } = await created.json();
  const fixturePath = "/api/runtime/sidequest/fixture";

  function mockRequest(path, method = "GET", body) {
    return fetch(`${testServerUrl}${path}`, {
      method,
      headers: { Authorization: token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000),
    });
  }
  t.after(async () => {
    await mockRequest("/api/runtime/apps", "DELETE");
  });

  const config = await mockRequest("/api/runtime/config", "POST", {
    endpoints: [
      { route: DISABLED_PATH, method: "*", forceProtectionOff: true },
    ],
  });
  equal(config.status, 200);

  const lookupDecoy = decoy("test decoy", {
    "Cache-Control": "public",
    "Content-Length": "1",
    "Transfer-Encoding": "chunked",
    "X-Test-Decoy": "true",
  });
  const fixture = await mockRequest(fixturePath, "POST", {
    config: {
      enabled: true,
      sidequestIPs: [IP],
      responseTimeoutMs,
      maxBodySizeBytes: 64,
      maxInflightRequests,
    },
    lookupResponses: [
      { path: DECOY_PATH, method: "GET", response: lookupDecoy },
      { path: DECOY_PATH, method: "HEAD", response: lookupDecoy },
      { path: FORM_PATH, method: "POST", response: formResponse },
      { path: FORM_PATH, method: "PUT", response: formResponse },
      {
        path: FORM_MISS_PATH,
        method: "POST",
        response: { ...formResponse, continuationId: "test-miss" },
      },
      { path: TIMEOUT_PATH, method: "POST", response: "timeout" },
    ],
    submitResponses: [
      {
        continuationId: formResponse.continuationId,
        expectedBodyFields: { challenge: "test-challenge" },
        response: decoy("test continuation response"),
      },
    ],
  });
  equal(fixture.status, 204);

  const app = fork(resolve(import.meta.dirname, "fixtures/sidequest-app.mjs"), {
    cwd: resolve(
      import.meta.dirname,
      "../../sample-apps/http-no-framework-esm"
    ),
    execArgv: ["--require", "@aikidosec/firewall/instrument"],
    env: {
      ...process.env,
      AIKIDO_TOKEN: token,
      AIKIDO_ENDPOINT: `${testServerUrl}/`,
    },
  });
  t.after(() => app.kill());
  const [port] = await Promise.race([
    once(app, "message", { signal: AbortSignal.timeout(5000) }),
    once(app, "exit").then(([code]) => {
      throw new Error(`Sample app exited before listening (${code})`);
    }),
  ]);

  const appUrl = `http://${IP}:${port}`;
  function send(path, options) {
    return fetch(`${appUrl}${path}`, {
      signal: AbortSignal.timeout(2000),
      ...options,
    });
  }
  async function traffic() {
    const response = await mockRequest(fixturePath);
    equal(response.status, 200);
    return response.json();
  }

  const deadline = performance.now() + 5000;
  while (true) {
    const response = await send("/sidequest-ready");
    await response.text();
    if ((await traffic()).lookups.length > 0) {
      break;
    }
    if (performance.now() >= deadline) {
      throw new Error("Sidequest config was not applied");
    }
    await delay(20);
  }

  return { appUrl, send, traffic };
}

test(
  "Sidequest serves decoys and preserves app requests on fallthrough",
  { timeout: 15000 },
  async (t) => {
    const { appUrl, send, traffic } = await startApp(t);

    let response = await send(`${DECOY_PATH}?source=test`);
    equal(response.status, 200);
    equal(response.headers.get("cache-control"), "no-store");
    equal(response.headers.get("x-test-decoy"), "true");
    equal(response.headers.get("content-length"), String("test decoy".length));
    equal(response.headers.get("transfer-encoding"), null);
    equal(await response.text(), "test decoy");
    deepEqual((await traffic()).lookups.at(-1), {
      ipAddress: IP,
      method: "GET",
      path: DECOY_PATH,
    });

    response = await send(DECOY_PATH, { method: "HEAD" });
    equal(response.status, 200);
    equal(await response.text(), "");

    const beforeSkipped = (await traffic()).lookups.length;
    response = await send(DISABLED_PATH);
    equal(response.status, 201);
    await response.text();
    equal((await traffic()).lookups.length, beforeSkipped);

    for (const method of ["POST", "PUT"]) {
      response = await send(FORM_PATH, {
        method,
        headers: {
          "Content-Type": "Application/X-WWW-Form-Urlencoded; charset=utf-8",
        },
        body: "challenge=test-challenge&field=example&extra=ignored",
      });
      equal(response.status, 200, method);
      equal(await response.text(), "test continuation response");
      const { lookups, submissions } = await traffic();
      equal(lookups.at(-1).method, method);
      deepEqual(submissions.at(-1), {
        ipAddress: IP,
        continuationId: "test-continuation",
        bodyFields: { field: "example", challenge: "test-challenge" },
      });
    }

    response = await send(FORM_PATH, {
      method: "POST",
      headers: JSON_HEADERS,
      body: '{"challenge":"test-challenge","field":"example","x":"y","n":1}',
    });
    equal(response.status, 200);
    equal(await response.text(), "test continuation response");
    deepEqual((await traffic()).submissions.at(-1), {
      ipAddress: IP,
      continuationId: "test-continuation",
      bodyFields: { field: "example", challenge: "test-challenge" },
    });

    for (const [path, headers, body, expectedSubmissions] of [
      ["/normal", FORM, "challenge=test-challenge&field=example", 0],
      [FORM_PATH, FORM, "challenge=wrong&field=example", 1],
      [FORM_MISS_PATH, FORM, "challenge=test-challenge&field=example", 1],
      [FORM_PATH, FORM, `challenge=test-challenge&field=${"x".repeat(64)}`, 0],
      [FORM_PATH, JSON_HEADERS, '["challenge","test-challenge"]', 0],
      [FORM_PATH, JSON_HEADERS, '{"challenge":"test-challenge"', 0],
    ]) {
      const previousSubmissions = (await traffic()).submissions.length;
      response = await send(path, { method: "POST", headers, body });
      equal(response.status, 201, body);
      equal(await response.text(), body);
      equal(
        (await traffic()).submissions.length - previousSubmissions,
        expectedSubmissions
      );
    }

    const previousSubmissions = (await traffic()).submissions.length;
    const replayedBody = await new Promise((resolve, reject) => {
      const req = request(`${appUrl}${FORM_PATH}`, {
        method: "POST",
        headers: FORM,
        signal: AbortSignal.timeout(2000),
      });
      req.on("error", reject);
      req.on("response", (res) => {
        req.end("&field=example");
        text(res).then(resolve, reject);
      });
      req.write("challenge=test-challenge");
    });
    equal(replayedBody, "challenge=test-challenge&field=example");
    equal((await traffic()).submissions.length, previousSubmissions);
  }
);

test(
  "Sidequest skips requests while all request slots are in use",
  { timeout: 15000 },
  async (t) => {
    const { send, traffic } = await startApp(t, {
      responseTimeoutMs: 1000,
      maxInflightRequests: 1,
    });
    const body = "challenge=test-challenge&field=example";

    async function checkWhileLookupIsPending() {
      const deadline = performance.now() + 1000;
      while (
        !(await traffic()).lookups.some(({ path }) => path === TIMEOUT_PATH)
      ) {
        if (performance.now() >= deadline) {
          throw new Error("Sidequest lookup did not start");
        }
        await delay(20);
      }

      const response = await send(DECOY_PATH);
      equal(response.status, 201);
      await response.text();
      equal(
        (await traffic()).lookups.some(({ path }) => path === DECOY_PATH),
        false
      );
    }

    const [timedOut] = await Promise.all([
      send(TIMEOUT_PATH, { method: "POST", headers: FORM, body }),
      checkWhileLookupIsPending(),
    ]);
    equal(timedOut.status, 201);
    equal(await timedOut.text(), body);
    equal((await traffic()).submissions.length, 0);

    const response = await send(DECOY_PATH);
    equal(response.status, 200);
    equal(await response.text(), "test decoy");
  }
);
