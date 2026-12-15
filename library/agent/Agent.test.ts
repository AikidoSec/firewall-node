import * as FakeTimers from "@sinonjs/fake-timers";
import { createServer } from "http";
import { hostname, platform, release } from "os";
import * as t from "tap";
import { getSemverNodeVersion } from "../helpers/getNodeVersion";
import { ip } from "../helpers/ipAddress";
import { wrap } from "../helpers/wrap";
import { MongoDB } from "../sinks/MongoDB";
import { Agent } from "./Agent";
import { ReportingAPIForTesting } from "./api/ReportingAPIForTesting";
import { ReportingAPIThatThrows } from "./api/ReportingAPIThatThrows";
import { Event, DetectedAttack } from "./api/Event";
import { Token } from "./api/Token";
import { Hooks } from "./hooks/Hooks";
import { LoggerForTesting } from "./logger/LoggerForTesting";
import { LoggerNoop } from "./logger/LoggerNoop";
import { Wrapper } from "./Wrapper";
import { Context } from "./Context";
import { createTestAgent } from "../helpers/createTestAgent";
import { setTimeout } from "node:timers/promises";
import { FetchListsAPIForTesting } from "./api/FetchListsAPIForTesting";
import { colorText } from "../helpers/colorText";
import { shutdown } from "./shutdown";
import { SignalsAPIForTesting } from "./signals/SignalsAPIForTesting";

t.beforeEach(() => {
  delete process.env.AIKIDO_INSTANCE_NAME;
});

t.afterEach(() => {
  delete process.env.AIKIDO_INSTANCE_NAME;
});

const mockedFetchListAPI = new FetchListsAPIForTesting({
  blockedIPAddresses: [
    {
      key: "some/key",
      source: "name",
      description: "Description",
      ips: ["1.3.2.0/24", "fe80::1234:5678:abcd:ef12/64"],
    },
  ],
  blockedUserAgents: "AI2Bot|Bytespider",
  allowedIPAddresses: [],
  monitoredIPAddresses: [],
  monitoredUserAgents: "",
  userAgentDetails: [
    {
      key: "AI2Bot",
      pattern: "AI2Bot",
    },
    {
      key: "Bytespider",
      pattern: "Bytespider",
    },
  ],
});

let logs: string[] = [];
wrap(console, "log", function log() {
  return function log(...args: string[]) {
    logs.push(...args);
  };
});

t.test("it throws error if serverless is empty string", async () => {
  t.throws(
    () =>
      new Agent(
        true,
        new LoggerNoop(),
        new ReportingAPIForTesting(),
        undefined,
        "",
        false,
        new FetchListsAPIForTesting()
      ),
    "Serverless cannot be an empty string"
  );
});

t.test("it sends started event", async (t) => {
  const logger = new LoggerForTesting();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([new MongoDB()]);

  // Require mongodb to see if agent logs message
  require("mongodb");

  t.match(api.getEvents(), [
    {
      type: "started",
      agent: {
        dryMode: false,
        hostname: hostname(),
        version: "0.0.0",
        ipAddress: ip(),
        packages: {},
        preventedPrototypePollution: false,
        nodeEnv: "",
        serverless: false,
        stack: [],
        os: {
          name: platform(),
          version: release(),
        },
        platform: {
          version: getSemverNodeVersion(),
          arch: process.arch,
        },
      },
      supportedFeatures: [
        "sidequest",
        "request_count_exclusions",
        "rate_limit_user_exclusions",
        "idor_protection",
        "packages",
        "ai_monitoring",
        "error_signals",
      ],
    },
  ]);

  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    "mongodb@6.21.0 is supported!",
  ]);
});

t.test("it throws error if already started", async () => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([new MongoDB()]);
  t.throws(() => agent.start([new MongoDB()]), "Agent already started!");
});

class WrapperForTesting implements Wrapper {
  wrap(hooks: Hooks) {
    hooks.addPackage("shell-quote").withVersion("^3.0.0");
  }
}

t.test("it logs if package is supported or not", async () => {
  const logger = new LoggerForTesting();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([new WrapperForTesting()]);

  agent.onPackageWrapped("shell-quote", { version: "1.8.1", supported: false });

  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    colorText("red", "shell-quote@1.8.1 is not supported!"),
  ]);
});

t.test("it starts in non-blocking mode", async () => {
  const logger = new LoggerForTesting();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    block: false,
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Dry mode enabled, no requests will be blocked!",
    "Found token, reporting enabled!",
  ]);
});

t.test("when prevent prototype pollution is enabled", async (t) => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.onPrototypePollutionPrevented();
  agent.start([]);
  t.match(api.getEvents(), [
    {
      agent: {
        preventedPrototypePollution: true,
      },
    },
  ]);
});

t.test("it does not start interval in serverless mode", async () => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
    serverless: "lambda",
  });
  // This would otherwise keep the process running
  agent.start([]);
});

t.test("when attack detected in blocking mode", async () => {
  logs = []; // Clear console logs

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
    block: true,
  });

  agent.onDetectedAttack({
    module: "mongodb",
    kind: "nosql_injection",
    blocked: true,
    source: "body",
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": "agent",
      },
      body: {},
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
    operation: "operation",
    payload: "payload",
    stack: "stack",
    paths: [".nested"],
    metadata: {
      db: "app",
    },
  });

  t.same(logs, [
    'Zen has blocked a NoSQL injection: kind="nosql_injection" operation="operation(...)" source="body.nested" ip="::1"',
  ]);

  t.match(api.getEvents(), [
    {
      type: "detected_attack",
      attack: {
        module: "mongodb",
        kind: "nosql_injection",
        blocked: true,
        source: "body",
        path: ".nested",
        stack: "stack",
        metadata: {
          db: "app",
        },
      },
      request: {
        method: "POST",
        ipAddress: "::1",
        userAgent: "agent",
        url: "http://localhost:4000",
        route: "/posts/:id",
      },
    },
  ]);
});

t.test("when attack detected in detection only mode", async () => {
  logs = []; // Clear console logs

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
    block: false,
  });

  agent.onDetectedAttack({
    module: "mongodb",
    kind: "nosql_injection",
    blocked: true,
    source: "body",
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": "agent",
      },
      body: {},
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
    operation: "operation",
    payload: "payload",
    stack: "stack",
    paths: [".nested"],
    metadata: {
      db: "app",
    },
  });

  t.same(logs, [
    'Zen has blocked a NoSQL injection: kind="nosql_injection" operation="operation(...)" source="body.nested" ip="::1"',
  ]);

  t.match(api.getEvents(), [
    {
      type: "detected_attack",
      attack: {
        module: "mongodb",
        kind: "nosql_injection",
        blocked: true,
        source: "body",
        path: ".nested",
        stack: "stack",
        metadata: {
          db: "app",
        },
      },
      request: {
        method: "POST",
        ipAddress: "::1",
        userAgent: "agent",
        url: "http://localhost:4000",
        route: "/posts/:id",
      },
    },
  ]);
});

t.test("it checks if user agent is a string", async () => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.onDetectedAttack({
    module: "mongodb",
    kind: "nosql_injection",
    blocked: true,
    source: "body",
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": undefined,
      },
      body: {},
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
    payload: "payload",
    operation: "operation",
    stack: "stack",
    paths: [".nested"],
    metadata: {
      db: "app",
    },
  });

  t.match(api.getEvents(), [
    {
      type: "detected_attack",
      attack: {
        module: "mongodb",
        kind: "nosql_injection",
        blocked: true,
        source: "body",
        path: ".nested",
        stack: "stack",
        metadata: {
          db: "app",
        },
      },
      request: {
        method: "POST",
        ipAddress: "::1",
        url: "http://localhost:4000",
      },
    },
  ]);
});

t.test(
  "it sends heartbeat when config says we didn't receive any stats",
  async () => {
    const clock = FakeTimers.install();

    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting({
      success: true,
      endpoints: [],
      configUpdatedAt: 0,
      heartbeatIntervalInMS: 10 * 60 * 1000,
      blockedUserIds: [],
      allowedIPAddresses: [],
      block: true,
      blockNewOutgoingRequests: false,
      excludedUserIdsFromRateLimiting: [],
    });
    const agent = createTestAgent({
      api,
      logger,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    agent.start([]);
    t.match(api.getEvents(), [
      {
        type: "started",
      },
    ]);

    // Increment total requests
    agent.getInspectionStatistics().onRequest();

    // After 5 seconds, nothing should happen
    clock.tick(1000 * 5);
    t.match(api.getEvents(), [
      {
        type: "started",
      },
    ]);

    // After a minute, we'll see that the dashboard didn't receive any stats yet
    // And then send a heartbeat
    clock.tick(60 * 1000);
    await clock.nextAsync();
    t.match(api.getEvents(), [
      {
        type: "started",
      },
      {
        type: "heartbeat",
      },
    ]);

    // We already reported initial stats, so we won't send another heartbeat
    clock.tick(60 * 1000);
    await clock.nextAsync();
    t.match(api.getEvents(), [
      {
        type: "started",
      },
      {
        type: "heartbeat",
      },
    ]);

    clock.uninstall();
  }
);

t.test(
  "it does not heartbeat when config says we didn't receive any stats and stats is empty",
  async () => {
    const clock = FakeTimers.install();

    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting({
      success: true,
      endpoints: [],
      configUpdatedAt: 0,
      heartbeatIntervalInMS: 10 * 60 * 1000,
      blockedUserIds: [],
      allowedIPAddresses: [],
      block: true,
      excludedUserIdsFromRateLimiting: [],
    });
    const agent = createTestAgent({
      api,
      logger,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    agent.start([]);
    t.match(api.getEvents(), [
      {
        type: "started",
      },
    ]);

    // After 5 seconds, nothing should happen
    clock.tick(1000 * 5);
    t.match(api.getEvents(), [
      {
        type: "started",
      },
    ]);

    // After a minute, we'll see that the dashboard didn't receive any stats yet
    // But the stats is still empty, so we won't send a heartbeat
    clock.tick(60 * 1000);
    await clock.nextAsync();
    t.match(api.getEvents(), [
      {
        type: "started",
      },
    ]);

    clock.uninstall();
  }
);

t.test("it sends heartbeat when reached max timings", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);
  for (let i = 0; i < 1000; i++) {
    agent.getInspectionStatistics().onInspectedCall({
      operation: "MongoDB.query",
      kind: "nosql_op",
      blocked: false,
      attackDetected: false,
      withoutContext: false,
    });
  }
  t.match(api.getEvents(), [
    {
      type: "started",
    },
  ]);
  for (let i = 0; i < 4001; i++) {
    agent.getInspectionStatistics().onInspectedCall({
      operation: "MongoDB.query",
      kind: "nosql_op",
      blocked: false,
      attackDetected: false,
      withoutContext: false,
    });
  }

  // After 5 seconds, nothing should happen
  clock.tick(1000 * 5);

  t.match(api.getEvents(), [
    {
      type: "started",
    },
  ]);

  // After 30 seconds, the first heartbeat should be sent
  clock.tick(30 * 1000);
  await clock.nextAsync();

  t.match(api.getEvents(), [
    {
      type: "started",
    },
    {
      type: "heartbeat",
    },
  ]);

  // After another 2 minutes, another heartbeat should be sent
  clock.tick(2 * 60 * 1000);
  await clock.nextAsync();

  t.match(api.getEvents(), [
    {
      type: "started",
    },
    {
      type: "heartbeat",
    },
    {
      type: "heartbeat",
    },
  ]);

  // Every 10 minutes, another heartbeat should be sent
  clock.tick(11 * 60 * 1000);
  await clock.nextAsync();

  t.match(api.getEvents(), [
    {
      type: "started",
    },
    {
      type: "heartbeat",
    },
    {
      type: "heartbeat",
    },
    {
      type: "heartbeat",
    },
  ]);

  // Every 10 minutes, another heartbeat should be sent
  clock.tick(11 * 60 * 1000);
  await clock.nextAsync();

  t.match(api.getEvents(), [
    {
      type: "started",
    },
    {
      type: "heartbeat",
    },
    {
      type: "heartbeat",
    },
    {
      type: "heartbeat",
    },
    {
      type: "heartbeat",
    },
  ]);

  clock.uninstall();
});

t.test("it logs when failed to report event", async () => {
  const logger = new LoggerForTesting();
  const api = new ReportingAPIThatThrows();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  await setTimeout(0);

  // @ts-expect-error Private method
  agent.heartbeat();

  await setTimeout(0);

  agent.onDetectedAttack({
    module: "mongodb",
    kind: "nosql_injection",
    blocked: true,
    source: "body",
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": "agent",
      },
      body: {},
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
    operation: "operation",
    stack: "stack",
    paths: [".nested"],
    payload: "payload",
    metadata: {
      db: "app",
    },
  });

  await setTimeout(0);

  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    "Heartbeat...",
    "Failed to do heartbeat",
    "Failed to report attack",
  ]);
});

t.test("unable to prevent prototype pollution", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerForTesting();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);
  agent.unableToPreventPrototypePollution({ mongoose: "1.0.0" });
  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    "Unable to prevent prototype pollution, incompatible packages found: mongoose@1.0.0",
  ]);

  clock.tick(1000 * 60 * 30);
  await clock.nextAsync();

  t.same(api.getEvents().length, 2);
  const [_, heartbeat] = api.getEvents();
  t.same(heartbeat.type, "heartbeat");
  t.same(heartbeat.agent.incompatiblePackages, {
    prototypePollution: {
      mongoose: "1.0.0",
    },
  });

  clock.uninstall();
});

t.test("when payload is object", async () => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.onDetectedAttack({
    module: "mongodb",
    kind: "nosql_injection",
    blocked: true,
    source: "body",
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": "agent",
      },
      body: "payload",
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
    operation: "operation",
    payload: { $gt: "" },
    stack: "stack",
    paths: [".nested"],
    metadata: {
      db: "app",
    },
  });

  agent.onDetectedAttack({
    module: "mongodb",
    kind: "nosql_injection",
    blocked: true,
    source: "body",
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": "agent",
      },
      body: "payload",
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
    operation: "operation",
    payload: "a".repeat(20000),
    stack: "stack",
    paths: [".nested"],
    metadata: {
      db: "app",
    },
  });

  function isDetectedAttack(event: Event): event is DetectedAttack {
    return event.type === "detected_attack";
  }

  t.same(
    api
      .getEvents()
      .filter(isDetectedAttack)
      .map((event) => event.attack.payload),
    [
      JSON.stringify({ $gt: "" }),
      JSON.stringify("a".repeat(20000)).substring(0, 4096),
    ]
  );
});

function getRouteContext(
  method: string,
  route: string,
  headers: Record<string, string> = {},
  body: any = undefined
): Context {
  return {
    method,
    route,
    headers,
    body,
    remoteAddress: "",
    url: `http://localhost${route}`,
    routeParams: {},
    query: {},
    cookies: {},
    source: "test",
  };
}

t.test("it sends hostnames and routes along with heartbeat", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  agent.onConnectHostname("aikido.dev", 443);
  agent.onConnectHostname("aikido.dev", 80);
  agent.onConnectHostname("google.com", 443);
  agent.onRouteExecute(getRouteContext("POST", "/posts/:id"));
  agent.onRouteExecute(getRouteContext("POST", "/posts/:id"));
  agent.onRouteExecute(getRouteContext("GET", "/posts/:id"));
  agent.onRouteExecute(getRouteContext("GET", "/"));
  agent.onRouteExecute(
    getRouteContext(
      "POST",
      "/publish",
      { "content-type": "application/json" },
      { a: 1, b: ["c", "d"] }
    )
  );

  api.clear();

  await agent.flushStats(1000);

  t.match(api.getEvents(), [
    {
      type: "heartbeat",
      middlewareInstalled: false,
      hostnames: [
        {
          hostname: "aikido.dev",
          port: 443,
          hits: 1,
        },
        {
          hostname: "aikido.dev",
          port: 80,
          hits: 1,
        },
        {
          hostname: "google.com",
          port: 443,
          hits: 1,
        },
      ],
      routes: [
        {
          method: "POST",
          path: "/posts/:id",
          hits: 2,
          graphql: undefined,
          apispec: {},
        },
        {
          method: "GET",
          path: "/posts/:id",
          hits: 1,
          graphql: undefined,
          apispec: {},
        },
        {
          method: "GET",
          path: "/",
          hits: 1,
          graphql: undefined,
          apispec: {},
        },
        {
          method: "POST",
          path: "/publish",
          hits: 1,
          graphql: undefined,
          apispec: {
            body: {
              type: "json",
              schema: {
                type: "object",
                properties: {
                  a: { type: "number" },
                  b: {
                    type: "array",
                    items: {
                      type: "string",
                    },
                  },
                },
              },
            },
            query: undefined,
            auth: undefined,
          },
        },
      ],
    },
  ]);

  clock.uninstall();
});

t.test(
  "it stays on blocking mode if server did not return block mode",
  async () => {
    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting();
    const agent = createTestAgent({
      api,
      logger,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    t.same(agent.shouldBlock(), true);
    agent.start([]);

    // Wait for the event to be sent
    await setTimeout(0);

    t.same(agent.shouldBlock(), true);
  }
);

t.test(
  "it stays on monitoring mode if server did not return block mode",
  async () => {
    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting();
    const agent = createTestAgent({
      block: false,
      api,
      logger,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    t.same(agent.shouldBlock(), false);
    agent.start([]);

    // Wait for the event to be sent
    await setTimeout(0);

    t.same(agent.shouldBlock(), false);
  }
);

t.test("it enables blocking mode after sending startup event", async () => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting({
    success: true,
    endpoints: [],
    configUpdatedAt: 0,
    heartbeatIntervalInMS: 10 * 60 * 1000,
    blockedUserIds: [],
    allowedIPAddresses: [],
    block: true,
    excludedUserIdsFromRateLimiting: [],
  });
  const agent = createTestAgent({
    token: new Token("123"),
    suppressConsoleLog: false,
    block: false,
    api,
    logger,
  });
  t.same(agent.shouldBlock(), false);
  agent.start([]);

  // Wait for the event to be sent
  await setTimeout(0);

  t.same(agent.shouldBlock(), true);
});

t.test("it goes into monitoring mode after sending startup event", async () => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting({
    success: true,
    endpoints: [],
    configUpdatedAt: 0,
    heartbeatIntervalInMS: 10 * 60 * 1000,
    blockedUserIds: [],
    allowedIPAddresses: [],
    block: false,
    excludedUserIdsFromRateLimiting: [],
  });
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  t.same(agent.shouldBlock(), true);
  agent.start([]);

  // Wait for the event to be sent
  await setTimeout(0);

  t.same(agent.shouldBlock(), false);
});

t.test(
  "it stores requestCountExclusions from the startup event response",
  async () => {
    const api = new ReportingAPIForTesting({
      success: true,
      endpoints: [],
      configUpdatedAt: 0,
      heartbeatIntervalInMS: 10 * 60 * 1000,
      blockedUserIds: [],
      allowedIPAddresses: [],
      excludedUserIdsFromRateLimiting: [],
      requestCountExclusions: { exact: ["/status"], suffix: ["/healthz"] },
    });
    const agent = createTestAgent({
      token: new Token("123"),
      suppressConsoleLog: false,
      api,
      logger: new LoggerNoop(),
    });
    t.same(agent.getConfig().isExcludedFromRequestCount("/status"), false);
    agent.start([]);

    // Wait for the event to be sent
    await setTimeout(0);

    t.same(agent.getConfig().isExcludedFromRequestCount("/status"), true);
    t.same(agent.getConfig().isExcludedFromRequestCount("/api/healthz"), true);
    t.same(agent.getConfig().isExcludedFromRequestCount("/other"), false);
  }
);

t.test(
  "it stores realtimeUpdatesEnabled from the startup event response",
  async () => {
    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting({
      success: true,
      endpoints: [],
      configUpdatedAt: 0,
      heartbeatIntervalInMS: 10 * 60 * 1000,
      blockedUserIds: [],
      allowedIPAddresses: [],
      excludedUserIdsFromRateLimiting: [],
      enabledFeatures: ["realtime_updates"],
    });
    const agent = createTestAgent({
      token: new Token("123"),
      suppressConsoleLog: false,
      api,
      logger,
    });
    t.same(agent.getConfig().isRealtimeUpdatesEnabled(), false);
    agent.start([]);

    // Wait for the event to be sent
    await setTimeout(0);

    t.same(agent.getConfig().isRealtimeUpdatesEnabled(), true);
  }
);

t.test(
  "it defaults realtimeUpdatesEnabled to false when absent from the response",
  async () => {
    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting({
      success: true,
      endpoints: [],
      configUpdatedAt: 0,
      heartbeatIntervalInMS: 10 * 60 * 1000,
      blockedUserIds: [],
      allowedIPAddresses: [],
      excludedUserIdsFromRateLimiting: [],
    });
    const agent = createTestAgent({
      token: new Token("123"),
      suppressConsoleLog: false,
      api,
      logger,
    });
    agent.start([]);

    // Wait for the event to be sent
    await setTimeout(0);

    t.same(agent.getConfig().isRealtimeUpdatesEnabled(), false);
  }
);

t.test(
  "it does not connect to the SSE stream when realtimeUpdatesEnabled is false",
  async () => {
    let requestReceived = false;
    const server = createServer((req, res) => {
      requestReceived = true;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    server.unref();
    server.on("connection", (socket) => socket.unref());
    const port = (server.address() as { port: number }).port;
    process.env.AIKIDO_REALTIME_ENDPOINT = `http://localhost:${port}/`;

    // isFeatureEnabled("sse") is forced true in unit tests unless we opt out,
    // which would mask the effect of enabledFeatures not including realtime_updates
    process.env.AIKIDO_UNIT_TESTS = "0";
    delete process.env.AIKIDO_FEATURE_SSE;

    try {
      const logger = new LoggerNoop();
      const api = new ReportingAPIForTesting({
        success: true,
        endpoints: [],
        configUpdatedAt: 0,
        heartbeatIntervalInMS: 10 * 60 * 1000,
        blockedUserIds: [],
        allowedIPAddresses: [],
        excludedUserIdsFromRateLimiting: [],
        enabledFeatures: [],
      });
      const agent = createTestAgent({
        token: new Token("123"),
        suppressConsoleLog: false,
        api,
        logger,
      });
      agent.start([]);

      await setTimeout(200);

      t.equal(requestReceived, false);
    } finally {
      delete process.env.AIKIDO_REALTIME_ENDPOINT;
      process.env.AIKIDO_UNIT_TESTS = "1";
    }
  }
);

t.test(
  "it connects to the SSE stream when realtimeUpdatesEnabled is true",
  async () => {
    let requestPath: string | undefined;
    const server = createServer((req, res) => {
      requestPath = req.url;
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(": ping\n\n");
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    server.unref();
    server.on("connection", (socket) => socket.unref());
    const port = (server.address() as { port: number }).port;
    process.env.AIKIDO_REALTIME_ENDPOINT = `http://localhost:${port}/`;

    try {
      const logger = new LoggerNoop();
      const api = new ReportingAPIForTesting({
        success: true,
        endpoints: [],
        configUpdatedAt: 0,
        heartbeatIntervalInMS: 10 * 60 * 1000,
        blockedUserIds: [],
        allowedIPAddresses: [],
        excludedUserIdsFromRateLimiting: [],
        enabledFeatures: ["realtime_updates"],
      });
      const agent = createTestAgent({
        token: new Token("123"),
        suppressConsoleLog: false,
        api,
        logger,
      });
      agent.start([]);

      await setTimeout(200);

      t.equal(requestPath, "/api/runtime/stream");
    } finally {
      delete process.env.AIKIDO_REALTIME_ENDPOINT;
      server.close();
    }
  }
);

t.test("it sends middleware installed with heartbeat", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  agent.onMiddlewareExecuted();

  api.clear();

  await agent.flushStats(1000);

  t.match(api.getEvents(), [
    {
      type: "heartbeat",
      hostnames: [],
      routes: [],
      middlewareInstalled: true,
    },
  ]);

  clock.uninstall();
});

t.test("it fetches blocked lists", async () => {
  const agent = createTestAgent({
    token: new Token("123"),
    suppressConsoleLog: false,
    fetchListsAPI: mockedFetchListAPI,
  });

  agent.start([]);

  await setTimeout(0);
  await agent.firewallListsUpdate;

  t.same(agent.getConfig().isIPAddressBlocked("1.3.2.4"), {
    blocked: true,
    reason: "Description",
    key: "some/key",
    source: "name",
  });
  t.same(agent.getConfig().isIPAddressBlocked("fe80::1234:5678:abcd:ef12"), {
    blocked: true,
    reason: "Description",
    key: "some/key",
    source: "name",
  });

  t.same(
    agent
      .getConfig()
      .isUserAgentBlocked(
        "Mozilla/5.0 (compatible) AI2Bot (+https://www.allenai.org/crawler)"
      ),
    {
      blocked: true,
    }
  );

  t.same(
    agent.getConfig().isUserAgentBlocked("Mozilla/5.0 (compatible) Bytespider"),
    {
      blocked: true,
    }
  );

  t.same(agent.getConfig().isUserAgentBlocked("Mozilla/5.0 (compatible)"), {
    blocked: false,
  });
});

t.test("it does not fetch blocked IPs if serverless", async () => {
  const agent = createTestAgent({
    token: new Token("123"),
    suppressConsoleLog: false,
    serverless: "gcp",
  });

  agent.start([]);

  t.same(agent.getConfig().isIPAddressBlocked("1.3.2.4"), {
    blocked: false,
  });

  t.same(agent.getConfig().isAllowedIPAddress("1.3.2.4"), {
    allowed: true,
    checked: false,
  });

  t.same(
    agent
      .getConfig()
      .isUserAgentBlocked(
        "Mozilla/5.0 (compatible) AI2Bot (+https://www.allenai.org/crawler)"
      ),
    {
      blocked: false,
    }
  );
});

t.test("it only allows some IP addresses", async () => {
  const agent = createTestAgent({
    token: new Token("123"),
    suppressConsoleLog: false,
    fetchListsAPI: new FetchListsAPIForTesting({
      blockedIPAddresses: [
        {
          key: "some/key",
          source: "name",
          description: "Description",
          ips: ["1.3.2.0/24", "fe80::1234:5678:abcd:ef12/64"],
        },
      ],
      blockedUserAgents: "AI2Bot|Bytespider",
      allowedIPAddresses: [
        {
          key: "some/key",
          source: "name",
          description: "Description",
          ips: ["4.3.2.1"],
        },
      ],
      monitoredIPAddresses: [],
      monitoredUserAgents: "",
      userAgentDetails: [
        {
          key: "AI2Bot",
          pattern: "AI2Bot",
        },
        {
          key: "Bytespider",
          pattern: "Bytespider",
        },
      ],
    }),
  });

  agent.start([]);

  await setTimeout(0);
  await agent.firewallListsUpdate;

  t.same(agent.getConfig().isIPAddressBlocked("1.3.2.4"), {
    blocked: true,
    reason: "Description",
    key: "some/key",
    source: "name",
  });
  t.same(agent.getConfig().isIPAddressBlocked("fe80::1234:5678:abcd:ef12"), {
    blocked: true,
    reason: "Description",
    key: "some/key",
    source: "name",
  });

  t.same(agent.getConfig().isAllowedIPAddress("1.2.3.4"), {
    allowed: false,
    checked: true,
  });
  t.same(agent.getConfig().isAllowedIPAddress("4.3.2.1"), {
    allowed: true,
    checked: true,
  });
});

t.test("it includes agent's own package in heartbeat", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  api.clear();

  await agent.flushStats(1000);

  t.match(api.getEvents(), [
    {
      type: "heartbeat",
      packages: [
        {
          name: "@aikidosec/firewall",
          version: "0.0.0",
          requiredAt: 0,
        },
      ],
    },
  ]);

  clock.uninstall();
});

t.test("it sends list hits in heartbeat stats", async () => {
  const clock = FakeTimers.install();

  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger: new LoggerNoop(),
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  const stats = agent.getInspectionStatistics();
  stats.onIPAddressMatches(["monitored/list"], ["blocked/list"]);
  stats.onUserAgentMatches(["ai_data_scrapers"], true);
  stats.onIPAllowlistCheck({ allowed: false });

  api.clear();
  await agent.flushStats(1000);

  const [heartbeat] = api.getEvents();
  t.match(heartbeat, {
    type: "heartbeat",
    stats: {
      lists: {
        ip: {
          "monitored/list": { blocked: 0, monitored: 1 },
          "blocked/list": { blocked: 1, monitored: 0 },
        },
        userAgent: { ai_data_scrapers: { blocked: 1, monitored: 0 } },
        ipAllowlist: { allowed: 0, blocked: 1 },
      },
    },
  });
  t.notOk(
    "userAgents" in (heartbeat as { stats: object }).stats ||
      "ipAddresses" in (heartbeat as { stats: object }).stats
  );

  t.same(stats.getStats().lists, { ip: {}, userAgent: {} });

  clock.uninstall();
});

t.test("attack wave detected event", async (t) => {
  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
    block: true,
  });

  agent.onDetectedAttackWave({
    request: {
      method: "POST",
      cookies: {},
      query: {},
      headers: {
        "user-agent": "agent",
      },
      body: {},
      url: "http://localhost:4000",
      remoteAddress: "::1",
      source: "express",
      route: "/posts/:id",
      routeParams: {},
    },
  });

  t.match(api.getEvents(), [
    {
      type: "detected_attack_wave",
      attack: {
        metadata: {
          samples: "[]",
        },
      },
      request: {
        ipAddress: "::1",
        userAgent: "agent",
        source: "express",
      },
    },
  ]);
});

t.test("it blocks new outgoing requests if config says so", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting({
    success: true,
    endpoints: [],
    configUpdatedAt: 0,
    heartbeatIntervalInMS: 10 * 60 * 1000,
    blockedUserIds: [],
    allowedIPAddresses: [],
    block: true,
    blockNewOutgoingRequests: true,
    domains: [
      { hostname: "example.com", mode: "block" },
      { hostname: "aikido.dev", mode: "allow" },
    ],
    excludedUserIdsFromRateLimiting: [],
  });
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  await agent.flushStats(1000);

  t.same(agent.getConfig().shouldBlockOutgoingRequest("foo.bar"), true);
  t.same(agent.getConfig().shouldBlockOutgoingRequest("example.com"), true);
  t.same(agent.getConfig().shouldBlockOutgoingRequest("aikido.dev"), false);

  clock.uninstall();
});

t.test(
  "it does not block new outgoing requests if config says so",
  async () => {
    const clock = FakeTimers.install();

    const logger = new LoggerNoop();
    const api = new ReportingAPIForTesting({
      success: true,
      endpoints: [],
      configUpdatedAt: 0,
      heartbeatIntervalInMS: 10 * 60 * 1000,
      blockedUserIds: [],
      allowedIPAddresses: [],
      block: true,
      blockNewOutgoingRequests: false,
      domains: [
        { hostname: "example.com", mode: "block" },
        { hostname: "aikido.dev", mode: "allow" },
      ],
      excludedUserIdsFromRateLimiting: [],
    });
    const agent = createTestAgent({
      api,
      logger,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    agent.start([]);

    await agent.flushStats(1000);

    t.same(agent.getConfig().shouldBlockOutgoingRequest("foo.bar"), false);
    t.same(agent.getConfig().shouldBlockOutgoingRequest("example.com"), true);
    t.same(agent.getConfig().shouldBlockOutgoingRequest("aikido.dev"), false);

    clock.uninstall();
  }
);

t.test("Wrapped packages is working correctly", async () => {
  const logger = new LoggerForTesting();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
  ]);

  agent.onPackageWrapped("shell-quote", { version: "1.8.1", supported: false });

  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    colorText("red", "shell-quote@1.8.1 is not supported!"),
  ]);

  agent.onPackageWrapped("shell-quote", { version: "3.0.0", supported: true });
  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    colorText("red", "shell-quote@1.8.1 is not supported!"),
    "shell-quote@3.0.0 is supported!",
  ]);

  // It does not log again if the same package is wrapped again
  agent.onPackageWrapped("shell-quote", { version: "3.0.0", supported: true });
  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    colorText("red", "shell-quote@1.8.1 is not supported!"),
    "shell-quote@3.0.0 is supported!",
  ]);

  // It logs again if the same package is wrapped with different version
  agent.onPackageWrapped("shell-quote", { version: "4.3.2", supported: true });
  t.same(logger.getMessages(), [
    "Starting agent v0.0.0...",
    "Found token, reporting enabled!",
    colorText("red", "shell-quote@1.8.1 is not supported!"),
    "shell-quote@3.0.0 is supported!",
    "shell-quote@4.3.2 is supported!",
  ]);
});

t.test("getHostname uses AIKIDO_INSTANCE_NAME env var when set", async (t) => {
  process.env.AIKIDO_INSTANCE_NAME = "my-instance";

  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  t.match(api.getEvents(), [
    {
      type: "started",
      agent: { hostname: "my-instance" },
    },
  ]);
});

t.test("getHostname trims whitespace from AIKIDO_INSTANCE_NAME", async (t) => {
  process.env.AIKIDO_INSTANCE_NAME = "  my-instance  ";

  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  t.match(api.getEvents(), [
    {
      type: "started",
      agent: { hostname: "my-instance" },
    },
  ]);
});

t.test(
  "getHostname falls back to os.hostname() when AIKIDO_INSTANCE_NAME is empty",
  async (t) => {
    process.env.AIKIDO_INSTANCE_NAME = "";
    const api = new ReportingAPIForTesting();
    const agent = createTestAgent({
      api,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    agent.start([]);

    t.match(api.getEvents(), [
      {
        type: "started",
        agent: { hostname: hostname() },
      },
    ]);
  }
);

t.test(
  "getHostname falls back to os.hostname() when AIKIDO_INSTANCE_NAME is whitespace-only",
  async (t) => {
    process.env.AIKIDO_INSTANCE_NAME = "   ";
    const api = new ReportingAPIForTesting();
    const agent = createTestAgent({
      api,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    agent.start([]);

    t.match(api.getEvents(), [
      {
        type: "started",
        agent: { hostname: hostname() },
      },
    ]);
  }
);

t.test(
  "getHostname falls back to os.hostname() when AIKIDO_INSTANCE_NAME is not set",
  async (t) => {
    delete process.env.AIKIDO_INSTANCE_NAME;

    const api = new ReportingAPIForTesting();
    const agent = createTestAgent({
      api,
      token: new Token("123"),
      suppressConsoleLog: false,
    });
    agent.start([]);

    t.match(api.getEvents(), [
      {
        type: "started",
        agent: { hostname: hostname() },
      },
    ]);
  }
);

t.test("it sends heartbeat when shutdown is called", async () => {
  const clock = FakeTimers.install();

  const logger = new LoggerNoop();
  const api = new ReportingAPIForTesting();
  const agent = createTestAgent({
    api,
    logger,
    token: new Token("123"),
    suppressConsoleLog: false,
  });
  agent.start([]);

  clock.tick(1000 * 5);

  t.match(api.getEvents(), [
    {
      type: "started",
    },
  ]);

  await shutdown();

  t.match(api.getEvents(), [
    {
      type: "started",
    },
    {
      type: "heartbeat",
    },
  ]);

  clock.uninstall();
});

const signalTestContext: Context = {
  url: "http://localhost/",
  method: "GET",
  query: {},
  headers: {},
  routeParams: {},
  remoteAddress: "1.2.3.4",
  body: undefined,
  cookies: {},
  source: "express",
  route: "/",
};

t.test("it queues error signals and flushes on shutdown", async (t) => {
  const signalsAPI = new SignalsAPIForTesting();
  const agent = createTestAgent({ token: new Token("123"), signalsAPI });

  agent.onErrorSignal(new Error("test"), signalTestContext);
  await agent.shutdown(1000);

  const batches = signalsAPI.getBatches();
  t.same(batches.length, 1);
  t.same(batches[0].agent.library, "firewall-node");
  t.same(batches[0].signals.length, 1);
  t.same(batches[0].signals[0].type, "error");
  t.same(batches[0].signals[0].metadata.message, "test");
});

t.test("it ignores errors without a token", async (t) => {
  const signalsAPI = new SignalsAPIForTesting();
  const agent = createTestAgent({ signalsAPI });

  agent.onErrorSignal(new Error("test"), signalTestContext);
  await agent.shutdown(1000);

  t.same(signalsAPI.getBatches(), []);
});

t.test("it ignores errors without a context or IP address", async (t) => {
  const signalsAPI = new SignalsAPIForTesting();
  const agent = createTestAgent({ token: new Token("123"), signalsAPI });

  agent.onErrorSignal(new Error("test"), undefined);
  agent.onErrorSignal(new Error("test"), {
    ...signalTestContext,
    remoteAddress: undefined,
  });
  await agent.shutdown(1000);

  t.same(signalsAPI.getBatches(), []);
});

t.test("it ignores bypassed IPs and requests", async (t) => {
  const signalsAPI = new SignalsAPIForTesting();
  const agent = createTestAgent({ token: new Token("123"), signalsAPI });
  agent.getConfig().updateConfig([], 0, [], ["1.2.3.4"]);

  agent.onErrorSignal(new Error("test"), signalTestContext);
  agent.onErrorSignal(new Error("test"), {
    ...signalTestContext,
    remoteAddress: "5.6.7.8",
    bypassRequest: true,
  });
  await agent.shutdown(1000);

  t.same(signalsAPI.getBatches(), []);
});
