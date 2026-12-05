import { isIP } from "node:net";
import { isPlainObject } from "../../helpers/isPlainObject";
import type { Token } from "../api/Token";
import type { Logger } from "../logger/Logger";
import { normalizeIP } from "./normalizeIP";
import { parseSidequestResponse } from "./parseSidequestResponse";
import type {
  SidequestAction,
  DecoyRequest,
  FormSubmission,
  SidequestAPI,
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
    this.fetchConfig().catch(() => {});

    this.interval = setInterval(() => {
      this.fetchConfig().catch(() => {});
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

  async fetchConfig(): Promise<void> {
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

    this.fetchConfig().catch(() => {});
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

  isSidequestIP(ip: string): boolean {
    if (!this.enabled || this.ips.size === 0) {
      return false;
    }

    const normalized = normalizeIP(ip);
    return normalized !== undefined && this.ips.has(normalized);
  }

  getSettings(): SidequestSettings {
    return this.settings;
  }

  async getDecoy(
    request: DecoyRequest,
    timeoutInMS: number
  ): Promise<SidequestAction | undefined> {
    try {
      return parseSidequestResponse(
        await this.api.getDecoy(this.token, request, timeoutInMS)
      );
    } catch {
      return undefined;
    }
  }

  async submitForm(
    submission: FormSubmission,
    timeoutInMS: number
  ): Promise<SidequestAction | undefined> {
    try {
      return parseSidequestResponse(
        await this.api.submitForm(this.token, submission, timeoutInMS)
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
