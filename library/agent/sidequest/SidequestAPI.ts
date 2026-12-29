import type { Token } from "../api/Token";

export interface SidequestAPI {
  getConfig(token: Token, timeoutInMS: number): Promise<unknown>;
}
