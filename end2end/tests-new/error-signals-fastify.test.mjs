import { spawn } from "node:child_process";
import { deepStrictEqual, equal, fail, match } from "node:assert";
import { resolve } from "node:path";
import { test } from "node:test";
import { getRandomPort } from "./utils/get-port.mjs";
import { timeout } from "./utils/timeout.mjs";
import {
  enableSidequest,
  testServerUrl,
  waitForSignals,
} from "./utils/signals.mjs";

const pathToAppDir = resolve(
  import.meta.dirname,
  "../../sample-apps/fastify-prehandler-hook"
);

test("it reports Fastify errors that result in a 5xx response as signals", async () => {
  const appResponse = await fetch(`${testServerUrl}/api/runtime/apps`, {
    method: "POST",
  });
  const { token } = await appResponse.json();
  await enableSidequest(token);
  const port = await getRandomPort();
  const server = spawn("node", ["./app.js", port], {
    cwd: pathToAppDir,
    env: {
      ...process.env,
      AIKIDO_TOKEN: token,
      AIKIDO_ENDPOINT: testServerUrl,
      AIKIDO_REALTIME_ENDPOINT: testServerUrl,
      AIKIDO_DEBUG: "true",
      AIKIDO_BLOCK: "true",
    },
  });

  try {
    server.on("error", (error) => {
      fail(error);
    });

    await timeout(2000);

    const paths = [
      ["/error-signals/handled-400", 400],
      [`/error-signals/attack?directory=${encodeURIComponent("../../")}`, 500],
      ["/error-signals/throws", 500],
      ["/error-signals/async-rejects", 500],
      ["/error-signals/hook-error", 500],
    ];

    for (const [path, status] of paths) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        signal: AbortSignal.timeout(5000),
      });
      equal(response.status, status, path);
    }

    const batches = await waitForSignals(token, 3, "error");
    const signals = batches
      .flatMap((batch) => batch.signals)
      .filter((signal) => signal.type === "error");

    deepStrictEqual(
      signals.map((signal) => signal.metadata.message),
      [
        "error-signals: thrown",
        "error-signals: async rejects",
        "error-signals: hook error",
      ]
    );

    for (const signal of signals) {
      equal(signal.type, "error");
      equal(signal.metadata.errorType, "Error");
      match(signal.request.ipAddress, /^(::ffff:)?127\.0\.0\.1$/);
      equal(signal.request.method, "GET");
      equal(signal.request.source, "fastify");
      equal(typeof signal.time, "number");
    }

    equal(signals[0].request.route, "/error-signals/throws");
    equal(signals[1].request.route, "/error-signals/async-rejects");
    equal(signals[2].request.route, "/error-signals/hook-error");

    equal(batches[0].agent.library, "firewall-node");
    equal(batches[0].agent.dryMode, false);
    match(batches[0].agent.version, /^\d+\.\d+\.\d+/);
  } finally {
    server.kill();
  }
});
