import * as t from "tap";
import { ReportingAPIForTesting } from "./ReportingAPIForTesting";
import { ReportingAPIThatValidatesToken } from "./ReportingAPIThatValidatesToken";
import { Event } from "./Event";
import { Token } from "./Token";

function generateStartedEvent(): Event {
  return {
    type: "started",
    supportedFeatures: [],
    time: Date.now(),
    agent: {
      version: "1.0.0",
      dryMode: false,
      hostname: "hostname",
      packages: {},
      ipAddress: "ipAddress",
      preventedPrototypePollution: false,
      nodeEnv: "",
      os: {
        name: "os",
        version: "version",
      },
      incompatiblePackages: {
        prototypePollution: {},
      },
      stack: [],
      serverless: false,
      library: "firewall-node",
      platform: {
        version: "version",
        arch: "arch",
      },
      supportedFeatures: [
        "sca_package_reporting",
        "ai_stats",
        "attack_wave_detection",
      ],
    },
  };
}

t.test("it ignores valid tokens", async () => {
  const api = new ReportingAPIForTesting();
  const validatesToken = new ReportingAPIThatValidatesToken(api);
  const token = new Token("123");

  const event = generateStartedEvent();
  t.same(await validatesToken.report(token, event, 5000), {
    success: true,
    endpoints: [],
    configUpdatedAt: 0,
    heartbeatIntervalInMS: 10 * 60 * 1000,
    blockedUserIds: [],
    allowedIPAddresses: [],
    blockNewOutgoingRequests: false,
    domains: [],
    excludedUserIdsFromRateLimiting: [],
  });
  t.same(api.getEvents(), [event]);

  t.same(await validatesToken.report(token, event, 5000), {
    success: true,
    endpoints: [],
    configUpdatedAt: 0,
    heartbeatIntervalInMS: 10 * 60 * 1000,
    blockedUserIds: [],
    allowedIPAddresses: [],
    blockNewOutgoingRequests: false,
    domains: [],
    excludedUserIdsFromRateLimiting: [],
  });
  t.same(api.getEvents(), [event, event]);
});

t.test("it stops sending requests if token is invalid", async () => {
  const api = new ReportingAPIForTesting({
    success: false,
    error: "invalid_token",
  });
  const validatesToken = new ReportingAPIThatValidatesToken(api);
  const token = new Token("123");

  const event = generateStartedEvent();
  t.same(await validatesToken.report(token, event, 5000), {
    success: false,
    error: "invalid_token",
  });
  t.same(api.getEvents(), [event]);

  t.same(await validatesToken.report(token, event, 5000), {
    success: false,
    error: "invalid_token",
  });
  t.same(api.getEvents(), [event]);
});

t.test("it ignores other errors", async () => {
  const api = new ReportingAPIForTesting({ success: false, error: "timeout" });
  const validatesToken = new ReportingAPIThatValidatesToken(api);
  const token = new Token("123");

  const event = generateStartedEvent();
  t.same(await validatesToken.report(token, event, 5000), {
    success: false,
    error: "timeout",
  });
  t.same(api.getEvents(), [event]);

  t.same(await validatesToken.report(token, event, 5000), {
    success: false,
    error: "timeout",
  });
  t.same(api.getEvents(), [event, event]);
});
