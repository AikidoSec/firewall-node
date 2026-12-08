import { setTimeout } from "node:timers/promises";
import * as t from "tap";
import { Token } from "../api/Token";
import { LoggerForTesting } from "../logger/LoggerForTesting";
import type { ErrorSignal, SignalsAgentInfo } from "./Signal";
import { SignalQueue } from "./SignalQueue";
import type { SignalsAPI, SignalsAPIResponse } from "./SignalsAPI";
import { SignalsAPIForTesting } from "./SignalsAPIForTesting";

const agentInfo: SignalsAgentInfo = {
  library: "firewall-node",
  version: "1.0.0",
  dryMode: false,
  hostname: "host",
  ipAddress: "10.0.0.1",
};

function signal(i = 0): ErrorSignal {
  return {
    type: "error",
    time: i,
    request: { ipAddress: "1.2.3.4", source: "express" },
    metadata: { message: `error ${i}` },
  };
}

function setup(api: SignalsAPI = new SignalsAPIForTesting()) {
  const logger = new LoggerForTesting();
  const queue = new SignalQueue(new Token("123"), logger, api, () => agentInfo);
  return { queue, logger };
}

t.test("it sends pending signals on shutdown", async (t) => {
  const api = new SignalsAPIForTesting();
  const { queue } = setup(api);

  queue.add(signal(1));
  queue.add(signal(2));
  await queue.shutdown(1000);

  t.same(api.getBatches(), [
    { agent: agentInfo, signals: [signal(1), signal(2)] },
  ]);
  t.same(queue.getPendingCount(), 0);
});

t.test("it sends at most 100 signals per batch", async (t) => {
  const api = new SignalsAPIForTesting();
  const { queue } = setup(api);

  for (let i = 0; i < 250; i++) {
    queue.add(signal(i));
  }
  await queue.shutdown(1000);

  t.same(
    api.getBatches().map((b) => b.signals.length),
    [100, 100, 50]
  );
});

t.test("it keeps up to 1000 signals and drops new ones", async (t) => {
  const { queue } = setup();

  for (let i = 0; i < 1000; i++) {
    t.ok(queue.add(signal(i)));
  }
  t.notOk(queue.add(signal(1000)));
  t.same(queue.getPendingCount(), 1000);
});

t.test("it flushes in the background every second", async (t) => {
  const api = new SignalsAPIForTesting();
  const { queue } = setup(api);
  t.teardown(() => queue.shutdown(0));

  queue.start();
  queue.add(signal(1));
  t.same(api.getBatches().length, 0);

  await setTimeout(1300);

  t.same(api.getBatches().length, 1);
  t.same(queue.getPendingCount(), 0);
});

t.test("it flushes when 100 signals are pending", async (t) => {
  const api = new SignalsAPIForTesting();
  const { queue } = setup(api);
  t.teardown(() => queue.shutdown(0));

  queue.start();
  for (let i = 0; i < 100; i++) {
    queue.add(signal(i));
  }
  await setTimeout(50);

  t.same(api.getBatches().length, 1);
  t.same(api.getBatches()[0].signals.length, 100);
});

t.test("it retries a 503 once", async (t) => {
  const results: SignalsAPIResponse[] = [
    { success: false, error: "unavailable" },
    { success: true },
  ];
  const api = new SignalsAPIForTesting(() => results.shift()!);
  const { queue, logger } = setup(api);

  queue.add(signal(1));
  await queue.shutdown(5000);

  t.same(api.getBatches().length, 2);
  t.same(api.getBatches()[0], api.getBatches()[1]);
  t.same(logger.getMessages(), []);
});

t.test("it drops the batch if the retry fails", async (t) => {
  const api = new SignalsAPIForTesting({
    success: false,
    error: "unavailable",
  });
  const { queue, logger } = setup(api);

  queue.add(signal(1));
  await queue.shutdown(5000);

  t.same(api.getBatches().length, 2);
  t.same(queue.getPendingCount(), 0);
  t.same(logger.getMessages(), ["Failed to send signals (unavailable)"]);
});

t.test("it does not retry other errors", async (t) => {
  for (const error of [
    "timeout",
    "rate_limited",
    "invalid_token",
    "unknown_error",
  ] as const) {
    const api = new SignalsAPIForTesting({ success: false, error });
    const { queue } = setup(api);

    queue.add(signal(1));
    await queue.shutdown(1000);

    t.same(api.getBatches().length, 1, error);
  }
});

t.test("it handles an API that throws", async (t) => {
  const api = new SignalsAPIForTesting(() => {
    throw new Error("secret 1.2.3.4");
  });
  const { queue, logger } = setup(api);

  queue.add(signal(1));
  await queue.shutdown(1000);

  t.same(logger.getMessages(), ["Failed to send signals (unknown_error)"]);
});

t.test("it rate limits diagnostics", async (t) => {
  const api = new SignalsAPIForTesting({
    success: false,
    error: "rate_limited",
  });
  const { queue, logger } = setup(api);

  for (let i = 0; i < 250; i++) {
    queue.add(signal(i));
  }
  await queue.shutdown(1000);

  t.same(api.getBatches().length, 3);
  t.same(logger.getMessages().length, 1);
});

t.test("it discards remaining signals at the shutdown deadline", async (t) => {
  let calls = 0;
  const api: SignalsAPI = {
    async send() {
      calls++;
      await setTimeout(500);
      return { success: true };
    },
  };
  const { queue } = setup(api);

  for (let i = 0; i < 250; i++) {
    queue.add(signal(i));
  }

  const start = performance.now();
  await queue.shutdown(100);

  t.ok(performance.now() - start < 400);
  t.same(calls, 1);
  t.same(queue.getPendingCount(), 0);

  await setTimeout(600);
  t.same(calls, 1);
});

t.test("it sends one batch at a time", async (t) => {
  let inflight = 0;
  let maxInflight = 0;
  const api: SignalsAPI = {
    async send() {
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      await setTimeout(10);
      inflight--;
      return { success: true };
    },
  };
  const { queue } = setup(api);
  t.teardown(() => queue.shutdown(0));

  queue.start();
  for (let i = 0; i < 300; i++) {
    queue.add(signal(i));
  }
  await queue.shutdown(2000);

  t.same(maxInflight, 1);
});
