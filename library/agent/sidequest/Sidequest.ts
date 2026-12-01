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
};

export class Sidequest {
  private updatedAt: number | undefined = undefined;
  private enabled = false;
  private ips = new Set<string>();
  private settings: SidequestSettings = {
    responseTimeoutMs: 0,
    maxBodySizeBytes: 0,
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

  private isNewer(updatedAt: number): boolean {
    return this.updatedAt === undefined || updatedAt > this.updatedAt;
  }

  private applyConfig(data: unknown) {
    if (
      !isPlainObject(data) ||
      !isPositiveInteger(data.updatedAt) ||
      typeof data.enabled !== "boolean" ||
      !Array.isArray(data.sidequestIPs) ||
      !isPositiveInteger(data.responseTimeoutMs) ||
      !isPositiveInteger(data.maxBodySizeBytes)
    ) {
      this.logger.log("Ignoring invalid Sidequest config");
      return;
    }

    if (!this.isNewer(data.updatedAt)) {
      return;
    }

    const ips = new Set<string>();
    for (const ip of data.sidequestIPs) {
      const normalized = typeof ip === "string" ? normalizeIP(ip) : undefined;
      if (!normalized) {
        this.logger.log("Ignoring invalid Sidequest config");
        return;
      }
      ips.add(normalized);
    }

    this.updatedAt = data.updatedAt;
    this.enabled = data.enabled;
    this.ips = ips;
    this.settings = {
      responseTimeoutMs: Math.min(
        data.responseTimeoutMs,
        MAX_RESPONSE_TIMEOUT_MS
      ),
      maxBodySizeBytes: Math.min(data.maxBodySizeBytes, MAX_BODY_SIZE_BYTES),
    };
  }

  onIPsChanged(data: unknown) {
    if (
      !isPlainObject(data) ||
      !isPositiveInteger(data.updatedAt) ||
      this.updatedAt === undefined ||
      !this.isNewer(data.updatedAt)
    ) {
      return;
    }

    const added = normalizeIPList(data.added);
    const removed = normalizeIPList(data.removed);
    if (!added || !removed || added.some((ip) => removed.includes(ip))) {
      return;
    }

    const ips = new Set(this.ips);
    for (const ip of removed) {
      ips.delete(ip);
    }
    for (const ip of added) {
      ips.add(ip);
    }

    this.ips = ips;
    this.updatedAt = data.updatedAt;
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

  lookup(
    lookup: SidequestLookup,
    timeoutInMS: number
  ): Promise<SidequestResponse | undefined> {
    return this.call(() => this.api.lookup(this.token, lookup, timeoutInMS));
  }

  submit(
    submission: SidequestSubmission,
    timeoutInMS: number
  ): Promise<SidequestResponse | undefined> {
    return this.call(() =>
      this.api.submit(this.token, submission, timeoutInMS)
    );
  }

  private async call(
    fn: () => Promise<unknown>
  ): Promise<SidequestResponse | undefined> {
    try {
      return parseSidequestResponse(await fn());
    } catch {
      return undefined;
    }
  }
}

function normalizeIPList(list: unknown): string[] | undefined {
  if (!Array.isArray(list)) {
    return undefined;
  }

  const result: string[] = [];
  for (const ip of list) {
    const normalized = typeof ip === "string" ? normalizeIP(ip) : undefined;
    if (!normalized) {
      return undefined;
    }
    result.push(normalized);
  }

  return result;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
