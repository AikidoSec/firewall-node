import type { Token } from "../api/Token";
import type { SignalsBatch } from "./Signal";
import type { SignalsAPI, SignalsAPIResponse } from "./SignalsAPI";

export class SignalsAPIForTesting implements SignalsAPI {
  private batches: SignalsBatch[] = [];

  constructor(
    private result: SignalsAPIResponse | (() => SignalsAPIResponse) = {
      success: true,
    }
  ) {}

  setResult(result: SignalsAPIResponse | (() => SignalsAPIResponse)) {
    this.result = result;
  }

  // oxlint-disable-next-line require-await
  async send(
    _token: Token,
    batch: SignalsBatch,
    _timeoutInMS: number
  ): Promise<SignalsAPIResponse> {
    this.batches.push(batch);

    return typeof this.result === "function" ? this.result() : this.result;
  }

  getBatches() {
    return this.batches;
  }

  clear() {
    this.batches = [];
  }
}
