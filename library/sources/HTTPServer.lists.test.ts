import * as t from "tap";
import type { AddressInfo } from "net";
import { Token } from "../agent/api/Token";
import { ReportingAPIForTesting } from "../agent/api/ReportingAPIForTesting";
import { fetch } from "../helpers/fetch";
import { HTTPServer } from "./HTTPServer";
import { createTestAgent } from "../helpers/createTestAgent";
import type { FetchListsAPIResponse } from "../agent/api/FetchListsAPI";

const agent = createTestAgent({
  token: new Token("123"),
  api: new ReportingAPIForTesting({
    success: true,
    configUpdatedAt: 0,
    allowedIPAddresses: [],
    blockedUserIds: [],
    endpoints: [],
    heartbeatIntervalInMS: 10 * 60 * 1000,
    excludedUserIdsFromRateLimiting: [],
  }),
});

agent.start([new HTTPServer()]);

t.setTimeout(30 * 1000);

const http = require("http") as typeof import("http");

const emptyLists: FetchListsAPIResponse = {
  allowedIPAddresses: [],
  blockedIPAddresses: [],
  monitoredIPAddresses: [],
  blockedUserAgents: "",
  monitoredUserAgents: "",
  userAgentDetails: [],
};

function ipList(key: string, ips: string[]) {
  return { key, ips, source: "test", description: key };
}

async function setLists(lists: Partial<FetchListsAPIResponse>) {
  await agent.getConfig().updateFirewallLists({ ...emptyLists, ...lists });
}

async function withServer(
  callback: (
    request: (headers?: Record<string, string>) => Promise<number>
  ) => Promise<void>
) {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    await callback(async (headers = {}) => {
      const response = await fetch({
        url: new URL(`http://localhost:${port}/test`),
        method: "GET",
        headers,
        timeoutInMS: 500,
        agent: new http.Agent({ keepAlive: false }),
      });
      return response.statusCode;
    });
  } finally {
    server.close();
  }
}

t.beforeEach(async () => {
  agent.getInspectionStatistics().reset();
  agent.getConfig().updateConfig([], 0, [], []);
  await setLists({});
});

function lists() {
  return agent.getInspectionStatistics().getStats().lists;
}

t.test(
  "it counts requests allowed and blocked by the IP allowlist",
  async (t) => {
    await setLists({
      allowedIPAddresses: [ipList("allow/office", ["8.8.8.8/32"])],
    });

    await withServer(async (request) => {
      t.equal(await request({ "x-forwarded-for": "8.8.8.8" }), 200);
      t.equal(await request({ "x-forwarded-for": "8.8.8.8" }), 200);
      t.equal(await request({ "x-forwarded-for": "1.2.3.4" }), 403);
    });

    t.same(lists(), {
      ip: {},
      userAgent: {},
      ipAllowlist: { allowed: 2, blocked: 1 },
    });
  }
);

t.test("it does not count the allowlist when it is empty", async (t) => {
  await withServer(async (request) => {
    t.equal(await request({ "x-forwarded-for": "1.2.3.4" }), 200);
  });

  t.same(lists(), { ip: {}, userAgent: {} });
});

t.test("it does not count the allowlist for private IPs", async (t) => {
  await setLists({
    allowedIPAddresses: [ipList("allow/office", ["8.8.8.8/32"])],
  });

  await withServer(async (request) => {
    t.equal(await request(), 200);
  });

  t.same(lists(), { ip: {}, userAgent: {} });
});

t.test(
  "it does not count IP or user agent lists when blocked by the allowlist",
  async (t) => {
    await setLists({
      allowedIPAddresses: [ipList("allow/office", ["8.8.8.8/32"])],
      monitoredIPAddresses: [ipList("monitored/scanners", ["1.2.3.4/32"])],
      blockedUserAgents: "GPTBot",
      userAgentDetails: [{ key: "ai_data_scrapers", pattern: "GPTBot" }],
    });

    await withServer(async (request) => {
      t.equal(
        await request({ "x-forwarded-for": "1.2.3.4", "user-agent": "GPTBot" }),
        403
      );
    });

    t.same(lists(), {
      ip: {},
      userAgent: {},
      ipAllowlist: { allowed: 0, blocked: 1 },
    });
  }
);

t.test("it counts every blocked list the IP matches", async (t) => {
  await setLists({
    blockedIPAddresses: [
      ipList("tor/exit_nodes", ["1.2.3.4/32"]),
      ipList("geoip/some-country", ["1.2.3.0/24"]),
      ipList("geoip/other-country", ["9.9.9.9/32"]),
    ],
  });

  await withServer(async (request) => {
    t.equal(await request({ "x-forwarded-for": "1.2.3.4" }), 403);
  });

  t.same(lists(), {
    ip: {
      "tor/exit_nodes": { blocked: 1, monitored: 0 },
      "geoip/some-country": { blocked: 1, monitored: 0 },
    },
    userAgent: {},
  });
});

t.test("it counts monitored and blocked IP lists together", async (t) => {
  await setLists({
    blockedIPAddresses: [ipList("tor/exit_nodes", ["1.2.3.4/32"])],
    monitoredIPAddresses: [ipList("monitored/scanners", ["1.2.3.4/32"])],
  });

  await withServer(async (request) => {
    t.equal(await request({ "x-forwarded-for": "1.2.3.4" }), 403);
  });

  t.same(lists(), {
    ip: {
      "tor/exit_nodes": { blocked: 1, monitored: 0 },
      "monitored/scanners": { blocked: 0, monitored: 1 },
    },
    userAgent: {},
  });
});

t.test("it counts blocked user agents as blocked", async (t) => {
  await setLists({
    blockedUserAgents: "GPTBot|ClaudeBot",
    monitoredUserAgents: "Google-Extended",
    userAgentDetails: [
      { key: "ai_data_scrapers", pattern: "GPTBot" },
      { key: "claudebot", pattern: "ClaudeBot" },
      { key: "google_extended", pattern: "Google-Extended" },
    ],
  });

  await withServer(async (request) => {
    t.equal(await request({ "user-agent": "GPTBot" }), 403);
    t.equal(await request({ "user-agent": "GPTBot" }), 403);
    t.equal(await request({ "user-agent": "ClaudeBot" }), 403);
    t.equal(await request({ "user-agent": "Google-Extended" }), 200);
  });

  t.same(lists(), {
    ip: {},
    userAgent: {
      ai_data_scrapers: { blocked: 2, monitored: 0 },
      claudebot: { blocked: 1, monitored: 0 },
      google_extended: { blocked: 0, monitored: 1 },
    },
  });
});

t.test("it does not count bypassed requests", async (t) => {
  agent.getConfig().updateConfig([], 0, [], ["1.2.3.4"]);
  await setLists({
    allowedIPAddresses: [ipList("allow/office", ["8.8.8.8/32"])],
    blockedIPAddresses: [ipList("tor/exit_nodes", ["1.2.3.4/32"])],
    monitoredIPAddresses: [ipList("monitored/scanners", ["1.2.3.4/32"])],
    blockedUserAgents: "GPTBot",
    userAgentDetails: [{ key: "ai_data_scrapers", pattern: "GPTBot" }],
  });

  await withServer(async (request) => {
    t.equal(
      await request({ "x-forwarded-for": "1.2.3.4", "user-agent": "GPTBot" }),
      200
    );
  });

  t.same(lists(), { ip: {}, userAgent: {} });
});
