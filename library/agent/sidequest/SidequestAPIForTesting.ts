import type { SidequestAPI } from "./SidequestAPI";

export const enabledSidequestConfig = {
  updatedAt: 1,
  enabled: true,
  sidequestIPs: [],
};

export class SidequestAPIForTesting implements SidequestAPI {
  constructor(private readonly config?: unknown) {}

  getConfig(): Promise<unknown> {
    return Promise.resolve(this.config);
  }
}
