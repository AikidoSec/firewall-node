import { setTimeout as sleep } from "node:timers/promises";
import type { Token } from "../api/Token";
import type { Logger } from "../logger/Logger";
import { Deadline } from "../sidequest/Deadline";
import type { Signal, SignalsAgentInfo, SignalsBatch } from "./Signal";
import type { SignalsAPI } from "./SignalsAPI";

const MAX_PENDING_SIGNALS = 1000;
const MAX_BATCH_SIZE = 100;
const FLUSH_INTERVAL_MS = 1000;
const HTTP_TIMEOUT_MS = 60 * 1000;
const RETRY_DELAY_MS = 1000;
const LOG_INTERVAL_MS = 60 * 1000;

export class SignalQueue {
  private pending: Signal[] = [];
  private timer: NodeJS.Timeout | undefined = undefined;
  private draining: Promise<void> | undefined = undefined;
  private started = false;
  private lastLogAt: number | undefined = undefined;

  constructor(
    private readonly token: Token,
    private readonly logger: Logger,
    private readonly api: SignalsAPI,
    private readonly getAgentInfo: () => SignalsAgentInfo
  ) {}

  add(signal: Signal): boolean {
    if (this.pending.length >= MAX_PENDING_SIGNALS) {
      return false;
    }

    this.pending.push(signal);

    if (this.started) {
      if (this.pending.length >= MAX_BATCH_SIZE) {
        this.drain();
      } else {
        this.scheduleFlush();
      }
    }

    return true;
  }

  getPendingCount(): number {
    return this.pending.length;
  }

  start() {
    if (this.started) {
      return;
    }

    this.started = true;

    if (this.pending.length > 0) {
      this.scheduleFlush();
    }
  }

  private scheduleFlush() {
    if (this.timer) {
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.drain().finally(() => {
        if (this.started && this.pending.length > 0) {
          this.scheduleFlush();
        }
      });
    }, FLUSH_INTERVAL_MS);
    this.timer.unref();
  }

  async shutdown(timeoutInMS: number): Promise<void> {
    this.started = false;
    clearTimeout(this.timer);
    this.timer = undefined;

    const deadline = new Deadline(timeoutInMS);

    await Promise.race([
      this.drain(deadline),
      sleep(deadline.remainingMs(), undefined, { ref: false }),
    ]);

    this.pending = [];
  }

  private drain(deadline?: Deadline): Promise<void> {
    this.draining ??= (async () => {
      while (this.pending.length > 0 && !deadline?.hasPassed()) {
        const signals = this.pending.splice(0, MAX_BATCH_SIZE);
        await this.sendBatch({ agent: this.getAgentInfo(), signals }, deadline);
      }
    })().finally(() => {
      this.draining = undefined;
    });

    return this.draining;
  }

  private async sendBatch(
    batch: SignalsBatch,
    deadline?: Deadline
  ): Promise<void> {
    let result = await this.attempt(batch, deadline);

    if (!result.success && result.error === "unavailable") {
      await sleep(RETRY_DELAY_MS, undefined, { ref: !!deadline });

      if (deadline?.hasPassed()) {
        return;
      }

      result = await this.attempt(batch, deadline);
    }

    if (!result.success) {
      this.log(`Failed to send signals (${result.error})`);
    }
  }

  private async attempt(batch: SignalsBatch, deadline?: Deadline) {
    const timeoutInMS = deadline
      ? Math.min(HTTP_TIMEOUT_MS, deadline.remainingMs())
      : HTTP_TIMEOUT_MS;

    try {
      return await this.api.send(this.token, batch, timeoutInMS);
    } catch {
      return { success: false, error: "unknown_error" } as const;
    }
  }

  private log(message: string) {
    const now = performance.now();
    if (
      this.lastLogAt !== undefined &&
      now - this.lastLogAt < LOG_INTERVAL_MS
    ) {
      return;
    }

    this.lastLogAt = now;
    this.logger.log(message);
  }
}
