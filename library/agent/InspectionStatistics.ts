import type { ListHitCounts, ListHits, OperationKind } from "./api/Event";

type OperationStats = {
  kind: OperationKind;
  withoutContext: number;
  total: number;
  interceptorThrewError: number;
  attacksDetected: {
    total: number;
    blocked: number;
  };
};

export class InspectionStatistics {
  private startedAt = Date.now();
  private operations: Record<string, OperationStats> = {};
  private requests: {
    total: number;
    aborted: number;
    rateLimited: number;
    attacksDetected: {
      total: number;
      blocked: number;
    };
    attackWaves: {
      total: number;
      blocked: number;
    };
  } = {
    total: 0,
    aborted: 0,
    rateLimited: 0,
    attacksDetected: { total: 0, blocked: 0 },
    attackWaves: {
      total: 0,
      blocked: 0,
    },
  };
  private ipLists = new Map<string, ListHitCounts>();
  private userAgentLists = new Map<string, ListHitCounts>();
  private ipAllowlist = { allowed: 0, blocked: 0 };

  isEmpty() {
    return (
      this.requests.total === 0 &&
      Object.keys(this.operations).length === 0 &&
      this.requests.attacksDetected.total === 0
    );
  }

  reset() {
    this.operations = {};
    this.requests = {
      total: 0,
      aborted: 0,
      rateLimited: 0,
      attacksDetected: { total: 0, blocked: 0 },
      attackWaves: {
        total: 0,
        blocked: 0,
      },
    };
    this.ipLists = new Map();
    this.userAgentLists = new Map();
    this.ipAllowlist = { allowed: 0, blocked: 0 };
    this.startedAt = Date.now();
  }

  getStats(): {
    operations: Record<string, OperationStats>;
    startedAt: number;
    requests: {
      total: number;
      aborted: number;
      rateLimited: number;
      attacksDetected: {
        total: number;
        blocked: number;
      };
      attackWaves: {
        total: number;
        blocked: number;
      };
    };
    lists: ListHits;
  } {
    const operations: Record<string, OperationStats> = {};
    for (const operation in this.operations) {
      const operationStats = this.operations[operation];
      operations[operation] = {
        kind: operationStats.kind,
        total: operationStats.total,
        attacksDetected: {
          total: operationStats.attacksDetected.total,
          blocked: operationStats.attacksDetected.blocked,
        },
        interceptorThrewError: operationStats.interceptorThrewError,
        withoutContext: operationStats.withoutContext,
      };
    }

    return {
      operations: operations,
      startedAt: this.startedAt,
      requests: this.requests,
      lists: this.getListHits(),
    };
  }

  private getListHits(): ListHits {
    const { allowed, blocked } = this.ipAllowlist;
    const lists: ListHits = {
      ip: Object.fromEntries(this.ipLists),
      userAgent: Object.fromEntries(this.userAgentLists),
    };
    if (allowed > 0 || blocked > 0) {
      lists.ipAllowlist = { allowed, blocked };
    }

    return lists;
  }

  private ensureOperationStats(operation: string, kind: OperationKind) {
    if (!this.operations[operation]) {
      this.operations[operation] = {
        withoutContext: 0,
        kind: kind,
        total: 0,
        interceptorThrewError: 0,
        attacksDetected: {
          total: 0,
          blocked: 0,
        },
      };
    }
  }

  interceptorThrewError(operation: string, kind: OperationKind) {
    if (operation.length === 0) {
      return;
    }

    this.ensureOperationStats(operation, kind);
    this.operations[operation].total += 1;
    this.operations[operation].interceptorThrewError += 1;
  }

  onDetectedAttack({ blocked }: { blocked: boolean }) {
    this.requests.attacksDetected.total += 1;
    if (blocked) {
      this.requests.attacksDetected.blocked += 1;
    }
  }

  onIPAddressMatches(monitoredKeys: string[], blockedKeys: string[]) {
    this.addHits(this.ipLists, monitoredKeys, "monitored");
    this.addHits(this.ipLists, blockedKeys, "blocked");
  }

  onUserAgentMatches(matches: string[], blocked: boolean) {
    this.addHits(
      this.userAgentLists,
      matches,
      blocked ? "blocked" : "monitored"
    );
  }

  private addHits(
    target: Map<string, ListHitCounts>,
    keys: string[],
    field: keyof ListHitCounts
  ) {
    for (const key of keys) {
      let counts = target.get(key);
      if (!counts) {
        counts = { blocked: 0, monitored: 0 };
        target.set(key, counts);
      }
      counts[field] += 1;
    }
  }

  onIPAllowlistCheck({ allowed }: { allowed: boolean }) {
    if (allowed) {
      this.ipAllowlist.allowed += 1;
    } else {
      this.ipAllowlist.blocked += 1;
    }
  }

  onAbortedRequest() {
    this.requests.aborted += 1;
  }

  onRequest() {
    this.requests.total += 1;
  }

  onRateLimitedRequest() {
    this.requests.rateLimited += 1;
  }

  onAttackWaveDetected() {
    this.requests.attackWaves.total += 1;
  }

  onInspectedCall({
    operation,
    kind,
    blocked,
    attackDetected,
    withoutContext,
  }: {
    operation: string;
    kind: OperationKind;
    attackDetected: boolean;
    blocked: boolean;
    withoutContext: boolean;
  }) {
    if (operation.length === 0) {
      return;
    }

    this.ensureOperationStats(operation, kind);

    this.operations[operation].total += 1;

    if (withoutContext) {
      this.operations[operation].withoutContext += 1;
      return;
    }

    if (attackDetected) {
      this.operations[operation].attacksDetected.total += 1;
      if (blocked) {
        this.operations[operation].attacksDetected.blocked += 1;
      }
    }
  }
}
