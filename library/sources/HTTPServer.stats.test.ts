import { Token } from "../agent/api/Token";
import * as t from "tap";
import { ReportingAPIForTesting } from "../agent/api/ReportingAPIForTesting";
import { fetch } from "../helpers/fetch";
import { HTTPServer } from "./HTTPServer";
import { createTestAgent } from "../helpers/createTestAgent";
import { withoutInspection } from "../agent/context/withoutInspection";
import { FetchListsAPIForTesting } from "../agent/api/FetchListsAPIForTesting";

// Before require("http")
const api = new ReportingAPIForTesting({
  success: true,
  configUpdatedAt: 0,
  allowedIPAddresses: [],
  blockedUserIds: [],
  endpoints: [
    {
      method: "GET",
      route: "/protection-off",
      forceProtectionOff: true,
      rateLimiting: {
        windowSizeInMS: 0,
        maxRequests: 0,
        enabled: false,
      },
    },
  ],
  heartbeatIntervalInMS: 10 * 60 * 1000,
  excludedUserIdsFromRateLimiting: [],
});

const agent = createTestAgent({
  token: new Token("123"),
  api,
  fetchListsAPI: new FetchListsAPIForTesting({
    allowedIPAddresses: [],
    blockedIPAddresses: [],
    monitoredIPAddresses: [
      {
        key: "known_threat_actors/public_scanners",
        ips: ["1.2.3.4/32"],
        source: "test",
        description: "Test IP list",
      },
    ],
    blockedUserAgents: "",
    monitoredUserAgents: "GPTBot|Google-Extended",
    userAgentDetails: [
      {
        key: "ai_data_scrapers",
        pattern: "GPTBot",
      },
      {
        key: "google_extended",
        pattern: "Google-Extended",
      },
    ],
  }),
});

agent.start([new HTTPServer()]);

t.setTimeout(30 * 1000);

const http = require("http") as typeof import("http");

t.beforeEach(() => {
  agent.getInspectionStatistics().reset();
});

t.test("it tracks monitored user agents", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3327, () => {
      Promise.all([
        fetch({
          url: new URL("http://localhost:3327/test"),
          method: "GET",
          headers: {
            "user-agent": "GPTBot",
          },
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3327/test"),
          method: "GET",
          headers: {
            "user-agent": "Google-Extended",
          },
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3327/test"),
          method: "GET",
          headers: {
            "user-agent": "Regular Browser",
          },
          timeoutInMS: 500,
        }),
      ]).then(([response1, response2, response3]) => {
        t.equal(response1.statusCode, 200);
        t.equal(response2.statusCode, 200);
        t.equal(response3.statusCode, 200);
        const stats = agent.getInspectionStatistics().getStats();
        t.same(stats.userAgents, {
          breakdown: {
            ai_data_scrapers: 1,
            google_extended: 1,
          },
        });
        t.same(stats.ipAddresses, {
          breakdown: {},
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it tracks monitored IP addresses", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3328, () => {
      Promise.all([
        fetch({
          url: new URL("http://localhost:3328/test"),
          method: "GET",
          headers: {
            "x-forwarded-for": "1.2.3.4",
          },
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3328/test"),
          method: "GET",
          headers: {
            "x-forwarded-for": "5.6.7.8",
          },
          timeoutInMS: 500,
        }),
      ]).then(([response1, response2]) => {
        t.equal(response1.statusCode, 200);
        t.equal(response2.statusCode, 200);
        const stats = agent.getInspectionStatistics().getStats();
        t.same(stats.userAgents, {
          breakdown: {},
        });
        t.same(stats.ipAddresses, {
          breakdown: {
            "known_threat_actors/public_scanners": 1,
          },
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it only counts once if multiple listeners", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  server.on("request", (req, res) => {
    // This is a second listener
  });

  server.on("request", (req, res) => {
    // This is a third listener
  });

  await new Promise<void>((resolve) => {
    server.listen(3329, () => {
      Promise.all([
        fetch({
          url: new URL("http://localhost:3329/test"),
          method: "GET",
          headers: {
            "user-agent": "GPTBot",
            "x-forwarded-for": "1.2.3.4",
          },
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3329/test"),
          method: "GET",
          headers: {
            "user-agent": "GPTBot",
            "x-forwarded-for": "1.2.3.4",
          },
          timeoutInMS: 500,
        }),
      ]).then(() => {
        const { userAgents, ipAddresses } = agent
          .getInspectionStatistics()
          .getStats();
        t.same(userAgents, {
          breakdown: {
            ai_data_scrapers: 2,
          },
        });
        t.same(ipAddresses, {
          breakdown: {
            "known_threat_actors/public_scanners": 2,
          },
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it counts requests for routes with forceProtectionOff", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3330, () => {
      Promise.all([
        fetch({
          url: new URL("http://localhost:3330/protection-off"),
          method: "GET",
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3330/test"),
          method: "GET",
          timeoutInMS: 500,
        }),
      ]).then(([response1, response2]) => {
        t.equal(response1.statusCode, 200);
        t.equal(response2.statusCode, 200);
        const { requests } = agent.getInspectionStatistics().getStats();
        t.same(requests.total, 2);
        server.close();
        resolve();
      });
    });
  });
});

t.test("it counts requests that end inside withoutInspection", async (t) => {
  const server = http.createServer((_req, res) => {
    withoutInspection(() => res.end("OK"));
  });
  t.teardown(() => server.close());

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected a TCP server address");
  }

  const response = await fetch({
    url: new URL(`http://localhost:${address.port}/scoped`),
    method: "GET",
    timeoutInMS: 500,
  });

  t.equal(response.statusCode, 200);
  t.equal(agent.getInspectionStatistics().getStats().requests.total, 1);
});

t.test(
  "it discovers but does not count requests for routes excluded from the request count",
  async () => {
    agent.getConfig().updateRequestCountExclusions({
      exact: ["/status"],
      suffix: ["/healthz"],
    });

    const server = http.createServer((req, res) => {
      res.setHeader("Content-Type", "text/plain");
      res.end("OK");
    });

    await new Promise<void>((resolve) => {
      server.listen(3331, () => {
        Promise.all([
          fetch({
            url: new URL("http://localhost:3331/status"),
            method: "GET",
            timeoutInMS: 500,
          }),
          fetch({
            url: new URL("http://localhost:3331/api/healthz"),
            method: "GET",
            timeoutInMS: 500,
          }),
          fetch({
            url: new URL("http://localhost:3331/test"),
            method: "GET",
            timeoutInMS: 500,
          }),
        ]).then(([response1, response2, response3]) => {
          t.equal(response1.statusCode, 200);
          t.equal(response2.statusCode, 200);
          t.equal(response3.statusCode, 200);
          const { requests } = agent.getInspectionStatistics().getStats();
          t.same(requests.total, 1);
          const routes = agent
            .getRoutes()
            .asArray()
            .map((r) => r.path);
          t.ok(routes.includes("/status"));
          t.ok(routes.includes("/api/healthz"));
          agent
            .getConfig()
            .updateRequestCountExclusions({ exact: [], suffix: [] });
          server.close();
          resolve();
        });
      });
    });
  }
);
