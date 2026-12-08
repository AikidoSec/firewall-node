import type { Token } from "../api/Token";
import type { SignalsBatch } from "./Signal";

export type SignalsAPIResponse =
  | { success: true }
  | {
      success: false;
      error:
        | "timeout"
        | "unavailable"
        | "rate_limited"
        | "invalid_token"
        | "unknown_error";
    };

export interface SignalsAPI {
  send(
    token: Token,
    batch: SignalsBatch,
    timeoutInMS: number
  ): Promise<SignalsAPIResponse>;
}
