import { isIP } from "node:net";
import { isPlainObject } from "../../helpers/isPlainObject";
import type { Token } from "../api/Token";
import type { Logger } from "../logger/Logger";
import { normalizeIP } from "./normalizeIP";
import { parseSidequestResponse } from "./parseSidequestResponse";
import type {
  SidequestAPI,
  SidequestLookup,
  SidequestResponse,
  SidequestSubmission,
} from "./SidequestAPI";

const POLL_INTERVAL_MS = 60 * 1000;
const CONFIG_TIMEOUT_MS = 3000;
const EVENT_REFRESH_THROTTLE_MS = 9 * 1000;
const MAX_RESPONSE_TIMEOUT_MS = 1000;
const MAX_BODY_SIZE_BYTES = 32 * 1024;

export type SidequestSettings = {
  responseTimeoutMs: number;
  maxBodySizeBytes: number;
  maxInflightRequests: number;
};

export class Sidequest {
  private lastAppliedUpdateAt = 0;
  private enabled = false;
  private ips = new Set<string>();
  private settings: SidequestSettings = {
    responseTimeoutMs: 0,
    maxBodySizeBytes: 0,
    maxInflightRequests: 0,
  };
  private interval: NodeJS.Timeout | undefined = undefined;
  private lastEventRefreshAt = performance.now() - EVENT_REFRESH_THROTTLE_MS;

  constructor(
    private readonly token: Token,
    private readonly logger: Logger,
    private readonly api: SidequestAPI
  ) {}

  start() {
    if (this.interval) {
      return;
    }

    // The SSE stream sends config-updated on connect, no need to fetch again
    this.lastEventRefreshAt = performance.now();
    this.refresh().catch(() => {});

    this.interval = setInterval(() => {
      this.refresh().catch(() => {});
    }, POLL_INTERVAL_MS);
    this.interval.unref();
  }

  stop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }

    this.enabled = false;
    this.ips = new Set();
  }

  async refresh(): Promise<void> {
    try {
      const data = await this.api.getConfig(this.token, CONFIG_TIMEOUT_MS);
      if (data === undefined) {
        return;
      }
      this.applyConfig(data);
    } catch (error) {
      this.logger.log(
        `Failed to fetch Sidequest config: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  onConfigUpdatedEvent() {
    const now = performance.now();
    if (now - this.lastEventRefreshAt < EVENT_REFRESH_THROTTLE_MS) {
      return;
    }
    this.lastEventRefreshAt = now;

    this.refresh().catch(() => {});
  }

  private isNewerUpdate(updatedAt: number): boolean {
    return updatedAt > this.lastAppliedUpdateAt;
  }

  private applyConfig(data: unknown) {
    if (
      !isPlainObject(data) ||
      !isPositiveInteger(data.updatedAt) ||
      typeof data.enabled !== "boolean" ||
      !isPositiveInteger(data.responseTimeoutMs) ||
      !isPositiveInteger(data.maxBodySizeBytes) ||
      !isPositiveInteger(data.maxInflightRequests)
    ) {
      this.logger.log("Ignoring invalid Sidequest config");
      return;
    }

    if (!this.isNewerUpdate(data.updatedAt)) {
      return;
    }
    if (!isIPList(data.sidequestIPs)) {
      this.logger.log("Ignoring invalid Sidequest config");
      return;
    }

    this.lastAppliedUpdateAt = data.updatedAt;
    this.enabled = data.enabled;
    this.ips = new Set(data.sidequestIPs);
    this.settings = {
      responseTimeoutMs: Math.min(
        data.responseTimeoutMs,
        MAX_RESPONSE_TIMEOUT_MS
      ),
      maxBodySizeBytes: Math.min(data.maxBodySizeBytes, MAX_BODY_SIZE_BYTES),
      maxInflightRequests: data.maxInflightRequests,
    };
  }

  onIPsChanged(data: unknown) {
    if (!isPlainObject(data) || !isPositiveInteger(data.updatedAt)) {
      return;
    }
    if (this.lastAppliedUpdateAt === 0 || !this.isNewerUpdate(data.updatedAt)) {
      return;
    }

    const { added, removed } = data;
    if (!isIPList(added) || !isIPList(removed)) {
      return;
    }

    const removals = new Set(removed);
    if (added.some((ip) => removals.has(ip))) {
      return;
    }

    for (const ip of removals) {
      this.ips.delete(ip);
    }
    for (const ip of added) {
      this.ips.add(ip);
    }
    this.lastAppliedUpdateAt = data.updatedAt;
  }

  getSettingsForIP(ip: string | undefined): SidequestSettings | undefined {
    if (!this.enabled || this.ips.size === 0 || !ip) {
      return undefined;
    }

    const normalized = normalizeIP(ip);
    if (!normalized || !this.ips.has(normalized)) {
      return undefined;
    }

    return this.settings;
  }

  async lookup(
    lookup: SidequestLookup,
    timeoutInMS: number
  ): Promise<SidequestResponse | undefined> {
    try {
      return parseSidequestResponse(
        await this.api.lookup(this.token, lookup, timeoutInMS)
      );
    } catch {
      return undefined;
    }
  }

  async submit(
    submission: SidequestSubmission,
    timeoutInMS: number
  ): Promise<SidequestResponse | undefined> {
    try {
      return parseSidequestResponse(
        await this.api.submit(this.token, submission, timeoutInMS)
      );
    } catch {
      return undefined;
    }
  }
}

function isIPList(list: unknown): list is string[] {
  return (
    Array.isArray(list) &&
    list.every(
      (ip) => typeof ip === "string" && isIP(ip) !== 0 && !ip.includes("%")
    )
  );
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
