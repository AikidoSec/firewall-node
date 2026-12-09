import { spawn } from "node:child_process";
import { deepStrictEqual, equal, fail, match } from "node:assert";
import { resolve } from "node:path";
import { test } from "node:test";
import { getRandomPort } from "./utils/get-port.mjs";
import { timeout } from "./utils/timeout.mjs";

const pathToAppDir = resolve(
  import.meta.dirname,
  "../../sample-apps/express5-esm"
);
const testServerUrl = "http://localhost:5874";

async function getBatches(token) {
  const response = await fetch(`${testServerUrl}/api/runtime/signals`, {
    headers: { Authorization: token },
    signal: AbortSignal.timeout(5000),
  });
  return await response.json();
}

async function waitForSignals(token, count) {
  const deadline = Date.now() + 10000;

  while (Date.now() < deadline) {
    const batches = await getBatches(token);
    const signals = batches.flatMap((batch) => batch.signals);

    if (signals.length >= count) {
      return batches;
    }

    await timeout(100);
  }

  throw new Error("Timed out waiting for signals");
}

test("it reports errors that result in a 5xx response as signals", async () => {
  const appResponse = await fetch(`${testServerUrl}/api/runtime/apps`, {
    method: "POST",
  });
  const { token } = await appResponse.json();
  const port = await getRandomPort();
  const server = spawn(
    "node",
    ["--import", "@aikidosec/firewall/instrument", "./app.js", port],
    {
      cwd: pathToAppDir,
      env: {
        ...process.env,
        AIKIDO_TOKEN: token,
        AIKIDO_ENDPOINT: testServerUrl,
        AIKIDO_REALTIME_ENDPOINT: testServerUrl,
        AIKIDO_DEBUG: "true",
        AIKIDO_BLOCK: "true",
      },
    }
  );

  try {
    server.on("error", (error) => {
      fail(error);
    });

    await timeout(2000);

    const paths = [
      ["/error-signals/handled-400", 400],
      [`/error-signals/attack?directory=${encodeURIComponent("../../")}`, 500],
      ["/error-signals/throws", 500],
      ["/error-signals/next-error", 500],
    ];

    for (const [path, status] of paths) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        signal: AbortSignal.timeout(5000),
      });
      equal(response.status, status, path);
    }

    const batches = await waitForSignals(token, 2);
    const signals = batches.flatMap((batch) => batch.signals);

    deepStrictEqual(
      signals.map((signal) => signal.metadata.message),
      ["error-signals: thrown", "error-signals: passed to next"]
    );

    for (const signal of signals) {
      equal(signal.type, "error");
      equal(signal.metadata.errorType, "Error");
      match(signal.request.ipAddress, /^(::ffff:)?127\.0\.0\.1$/);
      equal(signal.request.method, "GET");
      equal(signal.request.source, "express");
      equal(typeof signal.time, "number");
    }

    equal(signals[0].request.route, "/error-signals/throws");
    equal(signals[1].request.route, "/error-signals/next-error");

    equal(batches[0].agent.library, "firewall-node");
    equal(batches[0].agent.dryMode, false);
    match(batches[0].agent.version, /^\d+\.\d+\.\d+/);
  } finally {
    server.kill();
  }
});
