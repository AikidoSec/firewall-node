import { createServer } from "node:http";
import * as t from "tap";
import { Token } from "../api/Token";
import type { SignalsBatch } from "./Signal";
import { SignalsAPINodeHTTP } from "./SignalsAPINodeHTTP";

const batch: SignalsBatch = {
  agent: {
    library: "firewall-node",
    version: "1.0.0",
    dryMode: false,
    hostname: "host",
    ipAddress: "10.0.0.1",
  },
  signals: [
    {
      type: "error",
      time: 1,
      request: { ipAddress: "1.2.3.4", source: "express" },
      metadata: { message: "test" },
    },
  ],
};

async function setup(statusCode: number, delayMs = 0) {
  const requests: { url?: string; headers: unknown; body: string }[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      requests.push({ url: req.url, headers: req.headers, body });
      setTimeout(() => {
        res.statusCode = statusCode;
        res.end(JSON.stringify({ success: true, accepted: 1, rejected: 0 }));
      }, delayMs);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  process.env.AIKIDO_ENDPOINT = `http://localhost:${(server.address() as { port: number }).port}/`;
  t.teardown(() => {
    // closeAllConnections() is not available in Node.js 16
    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    server.close();
    delete process.env.AIKIDO_ENDPOINT;
  });

  return requests;
}

t.test("it posts the batch to the signals endpoint", async (t) => {
  const requests = await setup(200);
  const result = await new SignalsAPINodeHTTP().send(
    new Token("123"),
    batch,
    1000
  );

  t.same(result, { success: true });
  t.same(requests.length, 1);
  t.same(requests[0].url, "/api/runtime/signals");
  t.same(JSON.parse(requests[0].body), batch);
  t.match(requests[0].headers, {
    authorization: "123",
    "content-type": "application/json",
    "x-agent-library": "firewall-node",
  });
});

t.test("it maps status codes", async (t) => {
  const expected = {
    401: "invalid_token",
    429: "rate_limited",
    503: "unavailable",
    400: "unknown_error",
    413: "unknown_error",
    500: "unknown_error",
  } as const;

  for (const [status, error] of Object.entries(expected)) {
    await setup(Number(status));
    t.same(
      await new SignalsAPINodeHTTP().send(new Token("123"), batch, 1000),
      { success: false, error },
      status
    );
  }
});

t.test("it returns timeout", async (t) => {
  await setup(200, 500);
  t.same(await new SignalsAPINodeHTTP().send(new Token("123"), batch, 50), {
    success: false,
    error: "timeout",
  });
});

t.test("it returns unknown_error if the connection fails", async (t) => {
  process.env.AIKIDO_ENDPOINT = "http://localhost:1/";
  t.teardown(() => {
    delete process.env.AIKIDO_ENDPOINT;
  });
  t.same(await new SignalsAPINodeHTTP().send(new Token("123"), batch, 1000), {
    success: false,
    error: "unknown_error",
  });
});
