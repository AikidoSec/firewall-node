import type { SidequestAPI } from "./SidequestAPI";

export const enabledSidequestConfig = {
  updatedAt: 1,
  enabled: true,
  sidequestIPs: [],
  responseTimeoutMs: 300,
  maxBodySizeBytes: 1024,
  maxInflightRequests: 100,
};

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
