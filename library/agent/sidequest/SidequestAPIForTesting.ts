import type { SidequestAPI } from "./SidequestAPI";

export class SidequestAPIForTesting implements SidequestAPI {
  constructor(private readonly config?: unknown) {}

  getConfig(): Promise<unknown> {
    return Promise.resolve(this.config);
  }

  getDecoy(): Promise<unknown> {
    return Promise.resolve(undefined);
  }

  submitForm(): Promise<unknown> {
    return Promise.resolve(undefined);
  }
}
