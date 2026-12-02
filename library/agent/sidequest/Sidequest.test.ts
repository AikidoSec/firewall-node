import { createServer } from "node:http";
import { setTimeout } from "node:timers/promises";
import * as t from "tap";
import { Token } from "../api/Token";
import { LoggerNoop } from "../logger/LoggerNoop";
import { Sidequest } from "./Sidequest";
import { SidequestAPINodeHTTP } from "./SidequestAPINodeHTTP";

function config(overrides: Record<string, unknown> = {}) {
  return {
    updatedAt: 1796040000000,
    enabled: true,
    sidequestIPs: ["1.2.3.4", "2001:db8::1", "5.6.7.8"],
    responseTimeoutMs: 200,
    maxBodySizeBytes: 4096,
    maxInflightRequests: 100,
    ...overrides,
  };
}

async function setup(responses: Array<object | string | number>) {
  const requests: { url: string; headers: Record<string, unknown> }[] = [];
  const server = createServer((req, res) => {
    requests.push({ url: req.url ?? "", headers: req.headers });
    const next = responses.length > 1 ? responses.shift() : responses[0];
    if (typeof next === "number") {
      res.statusCode = next;
      res.end();
      return;
    }
    res.end(JSON.stringify(next));
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;
  process.env.AIKIDO_ENDPOINT = `http://localhost:${port}/`;

  const sidequest = new Sidequest(
    new Token("123"),
    new LoggerNoop(),
    new SidequestAPINodeHTTP()
  );
  t.teardown(() => {
    sidequest.stop();
    server.close();
    delete process.env.AIKIDO_ENDPOINT;
  });

  return { sidequest, requests };
}

const later = 1796043600000;

t.test("it is not eligible before a config has been fetched", async (t) => {
  const { sidequest } = await setup([config()]);
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined);
});

t.test("it fetches the config", async (t) => {
  const { sidequest, requests } = await setup([config()]);
  await sidequest.refresh();

  t.equal(requests[0].url, "/api/runtime/sidequest/config");
  t.equal(requests[0].headers.authorization, "123");
  t.same(sidequest.getSettingsForIP("1.2.3.4"), {
    responseTimeoutMs: 200,
    maxBodySizeBytes: 4096,
    maxInflightRequests: 100,
  });
  t.ok(sidequest.getSettingsForIP("::ffff:1.2.3.4"));
  t.ok(sidequest.getSettingsForIP("2001:DB8:0:0:0:0:0:1"));
  t.ok(sidequest.getSettingsForIP("::ffff:5.6.7.8"));
  t.same(sidequest.getSettingsForIP("1.2.3.5"), undefined);
  t.same(sidequest.getSettingsForIP("invalid"), undefined);
  t.same(sidequest.getSettingsForIP(undefined), undefined);
});

t.test("it does nothing if disabled", async (t) => {
  const { sidequest } = await setup([config({ enabled: false })]);
  await sidequest.refresh();
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined);
});

t.test("it limits the timeout and body size", async (t) => {
  const { sidequest } = await setup([
    config({ responseTimeoutMs: 60000, maxBodySizeBytes: 100 * 1024 * 1024 }),
  ]);
  await sidequest.refresh();
  t.same(sidequest.getSettingsForIP("1.2.3.4"), {
    responseTimeoutMs: 1000,
    maxBodySizeBytes: 32 * 1024,
    maxInflightRequests: 100,
  });
});

t.test("it ignores invalid configs and keeps the last one", async (t) => {
  const responses = [
    config(),
    config({ updatedAt: later, responseTimeoutMs: 0 }),
    config({ updatedAt: later, maxBodySizeBytes: 1.5 }),
    ...[undefined, 0, -1, 1.5, "100"].map((maxInflightRequests) =>
      config({ updatedAt: later, enabled: false, maxInflightRequests })
    ),
    config({ updatedAt: later, sidequestIPs: ["nope"] }),
    config({ updatedAt: later, sidequestIPs: "1.2.3.4" }),
    config({ updatedAt: undefined }),
    config({ updatedAt: "2026-08-24T13:00:00.000000Z" }),
    config({ updatedAt: 0 }),
    config({ updatedAt: -1 }),
    "not an object",
    500,
    204,
  ];
  const { sidequest } = await setup(responses);
  for (let i = 0, count = responses.length; i < count; i++) {
    await sidequest.refresh();
    t.ok(sidequest.getSettingsForIP("1.2.3.4"), `refresh ${i}`);
  }
});

t.test("it ignores snapshots that are not newer", async (t) => {
  const { sidequest } = await setup([
    config(),
    config({ sidequestIPs: ["9.9.9.9"] }),
    config({
      updatedAt: 1796036400000,
      sidequestIPs: ["9.9.9.9"],
    }),
    config({
      updatedAt: 1796040000001,
      sidequestIPs: ["9.9.9.9"],
    }),
  ]);
  await sidequest.refresh();
  await sidequest.refresh();
  await sidequest.refresh();
  t.ok(sidequest.getSettingsForIP("1.2.3.4"));
  await sidequest.refresh();
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined);
  t.ok(sidequest.getSettingsForIP("9.9.9.9"));
});

t.test("it applies realtime IP updates", async (t) => {
  const { sidequest } = await setup([config()]);

  sidequest.onIPsChanged({
    added: ["7.7.7.7"],
    removed: [],
    updatedAt: 1796040001000,
  });
  t.same(sidequest.getSettingsForIP("7.7.7.7"), undefined, "no snapshot yet");

  await sidequest.refresh();

  sidequest.onIPsChanged({
    added: ["7.7.7.7"],
    removed: [],
    updatedAt: 1796040001000,
  });
  t.ok(sidequest.getSettingsForIP("7.7.7.7"));

  sidequest.onIPsChanged({
    added: ["8.8.8.8"],
    removed: ["7.7.7.7", "1.2.3.4"],
    updatedAt: 1796040002000,
  });
  t.same(sidequest.getSettingsForIP("7.7.7.7"), undefined);
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined);
  t.ok(sidequest.getSettingsForIP("8.8.8.8"));

  sidequest.onIPsChanged({
    added: ["1.2.3.4"],
    removed: [],
    updatedAt: 1796040002000,
  });
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined, "not newer");

  await sidequest.refresh();
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined, "stale snapshot");
  t.ok(sidequest.getSettingsForIP("8.8.8.8"));
});

t.test("it ignores invalid realtime IP updates", async (t) => {
  const { sidequest } = await setup([config()]);
  await sidequest.refresh();

  const updatedAt = 1796040005000;
  const invalid: unknown[] = [
    null,
    { added: ["9.9.9.9"], removed: [] },
    { added: ["9.9.9.9"], updatedAt },
    { added: [], removed: "1.2.3.4", updatedAt },
    { added: ["9.9.9.9", "invalid"], removed: ["1.2.3.4"], updatedAt },
    { added: ["9.9.9.9"], removed: ["1.2.3.4", "invalid"], updatedAt },
    { added: ["9.9.9.9"], removed: ["9.9.9.9"], updatedAt },
    { added: ["9.9.9.9"], removed: [], updatedAt: "1796040005000" },
    { added: ["9.9.9.9"], removed: [], updatedAt: 0 },
  ];
  for (const data of invalid) {
    sidequest.onIPsChanged(data);
    t.ok(sidequest.getSettingsForIP("1.2.3.4"), JSON.stringify(data));
    t.same(sidequest.getSettingsForIP("9.9.9.9"), undefined);
  }

  sidequest.onIPsChanged({
    added: ["9.9.9.9"],
    removed: ["1.2.3.4"],
    updatedAt,
  });
  t.ok(sidequest.getSettingsForIP("9.9.9.9"));
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined);
});

t.test("it throttles refreshes triggered by events", async (t) => {
  const { sidequest, requests } = await setup([config()]);
  sidequest.onConfigUpdatedEvent();
  sidequest.onConfigUpdatedEvent();
  sidequest.onConfigUpdatedEvent();
  await sidequest.refresh();
  await setTimeout(100);
  t.equal(requests.length, 2);
});

t.test("it stops", async (t) => {
  const { sidequest } = await setup([config()]);
  await sidequest.refresh();
  sidequest.stop();
  t.same(sidequest.getSettingsForIP("1.2.3.4"), undefined);
});
