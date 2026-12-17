import * as FakeTimers from "@sinonjs/fake-timers";
import * as t from "tap";
import { InspectionStatistics } from "./InspectionStatistics";

t.test("it resets stats", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: false,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 0,
        withoutContext: 0,
        total: 1,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.tick(1000);
  stats.reset();
  t.same(stats.getStats(), {
    operations: {},
    startedAt: 1000,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it keeps track of amount of calls", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: false,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 0,
        withoutContext: 0,
        total: 1,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onInspectedCall({
    withoutContext: true,
    blocked: false,
    attackDetected: false,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 0,
        withoutContext: 1,
        total: 2,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.interceptorThrewError("mongodb.query", "nosql_op");

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 1,
        withoutContext: 1,
        total: 3,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: true,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 1,
          blocked: 0,
        },
        interceptorThrewError: 1,
        withoutContext: 1,
        total: 4,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onInspectedCall({
    withoutContext: false,
    blocked: true,
    attackDetected: true,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 2,
          blocked: 1,
        },
        interceptorThrewError: 1,
        withoutContext: 1,
        total: 5,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.tick(1000);

  for (let i = 0; i < 50; i++) {
    stats.onInspectedCall({
      withoutContext: false,
      kind: "nosql_op",
      operation: "mongodb.query",
      blocked: false,
      attackDetected: false,
    });
  }

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 2,
          blocked: 1,
        },
        interceptorThrewError: 1,
        withoutContext: 1,
        total: 55,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it keeps track of requests", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onRequest();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 1,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onRequest();
  stats.onDetectedAttack({ blocked: false });

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 2,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 1,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onRequest();
  stats.onDetectedAttack({ blocked: true });

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 3,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 2,
        blocked: 1,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.tick(1000);

  stats.reset();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 1000,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it keeps track of aborted requests", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  stats.onAbortedRequest();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 1,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it keeps track of list hits", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  stats.onIPAddressMatches(
    ["geoip/some-country"],
    ["known_threat_actors/public_scanners", "tor/exit_nodes"]
  );
  stats.onIPAddressMatches(["geoip/some-country"], []);
  stats.onUserAgentMatches(["ai_data_scrapers"], true);
  stats.onUserAgentMatches(["ai_data_scrapers"], false);
  stats.onIPAllowlistCheck({ allowed: true });
  stats.onIPAllowlistCheck({ allowed: true });
  stats.onIPAllowlistCheck({ allowed: false });

  t.same(stats.getStats().lists, {
    ip: {
      "geoip/some-country": { blocked: 0, monitored: 2 },
      "known_threat_actors/public_scanners": { blocked: 1, monitored: 0 },
      "tor/exit_nodes": { blocked: 1, monitored: 0 },
    },
    userAgent: { ai_data_scrapers: { blocked: 1, monitored: 1 } },
    ipAllowlist: { allowed: 2, blocked: 1 },
  });

  stats.reset();
  t.same(stats.getStats().lists, { ip: {}, userAgent: {} });

  clock.uninstall();
});

t.test("it only reports ipAllowlist when it has counts", async () => {
  const stats = new InspectionStatistics();
  t.same(stats.getStats().lists, { ip: {}, userAgent: {} });

  stats.onIPAllowlistCheck({ allowed: false });
  t.same(stats.getStats().lists.ipAllowlist, { allowed: 0, blocked: 1 });

  stats.reset();
  t.same(stats.getStats().lists, { ip: {}, userAgent: {} });
});

t.test("it keeps track of multiple operations of the same kind", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: false,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: false,
    operation: "mongodb.insert",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 0,
        withoutContext: 0,
        total: 1,
      },
      "mongodb.insert": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 0,
        withoutContext: 0,
        total: 1,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  // Test that each operation maintains its own stats
  stats.onInspectedCall({
    withoutContext: true,
    blocked: false,
    attackDetected: false,
    operation: "mongodb.query",
    kind: "nosql_op",
  });

  stats.onInspectedCall({
    withoutContext: false,
    blocked: true,
    attackDetected: true,
    operation: "mongodb.insert",
    kind: "nosql_op",
  });

  t.same(stats.getStats(), {
    operations: {
      "mongodb.query": {
        kind: "nosql_op",
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
        interceptorThrewError: 0,
        withoutContext: 1,
        total: 2,
      },
      "mongodb.insert": {
        kind: "nosql_op",
        attacksDetected: {
          total: 1,
          blocked: 1,
        },
        interceptorThrewError: 0,
        withoutContext: 0,
        total: 2,
      },
    },
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it handles empty operation strings", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  // Test onInspectedCall with empty operation
  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: false,
    operation: "",
    kind: "nosql_op",
  });

  // Test interceptorThrewError with empty operation
  stats.interceptorThrewError("", "nosql_op");

  // Verify no operation was added
  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it handles empty operation strings", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  // Test onInspectedCall with empty operation
  stats.onInspectedCall({
    withoutContext: false,
    blocked: false,
    attackDetected: false,
    operation: "",
    kind: "nosql_op",
  });

  // Test interceptorThrewError with empty operation
  stats.interceptorThrewError("", "nosql_op");

  // Verify no operation was added
  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it increments rateLimited requests", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  stats.onRateLimitedRequest();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 1,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});

t.test("it increments attack wave stats", async () => {
  const clock = FakeTimers.install();

  const stats = new InspectionStatistics();

  stats.onAttackWaveDetected();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 1,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.onAttackWaveDetected();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 2,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  stats.reset();

  t.same(stats.getStats(), {
    operations: {},
    startedAt: 0,
    requests: {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: {
        total: 0,
        blocked: 0,
      },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    },
    lists: { ip: {}, userAgent: {} },
  });

  clock.uninstall();
});
