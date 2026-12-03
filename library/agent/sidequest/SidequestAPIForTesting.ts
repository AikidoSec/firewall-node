import type { SidequestAPI } from "./SidequestAPI";

export class SidequestAPIForTesting implements SidequestAPI {
  constructor(private readonly config?: unknown) {}

  getConfig(): Promise<unknown> {
    return Promise.resolve(this.config);
  }

  lookup(): Promise<unknown> {
    return Promise.resolve(undefined);
  }

  submit(): Promise<unknown> {
    return Promise.resolve(undefined);
  }
}
