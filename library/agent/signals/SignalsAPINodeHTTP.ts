import { createSafeObject } from "../../helpers/createSafeObject";
import { fetch } from "../../helpers/fetch";
import type { Token } from "../api/Token";
import { getAPIURL } from "../getAPIURL";
import { getCommonAgentHeaders } from "../getCommonAgentHeaders";
import { redactErrorSignals } from "./redactErrorSignals";
import type { SignalsBatch } from "./Signal";
import type { SignalsAPI, SignalsAPIResponse } from "./SignalsAPI";

export class SignalsAPINodeHTTP implements SignalsAPI {
  async send(
    token: Token,
    batch: SignalsBatch,
    timeoutInMS: number
  ): Promise<SignalsAPIResponse> {
    let response;
    try {
      const signals = await redactErrorSignals(batch.signals);
      response = await fetch({
        url: new URL(`${getAPIURL().toString()}api/runtime/signals`),
        method: "POST",
        headers: {
          ...getCommonAgentHeaders(),
          "Content-Type": "application/json",
          Authorization: token.asString(),
        },
        body: JSON.stringify(createSafeObject(batch, { signals })),
        timeoutInMS,
      });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes("timed out")) {
        return { success: false, error: "timeout" };
      }

      return { success: false, error: "unknown_error" };
    }

    switch (response.statusCode) {
      case 200:
        return { success: true };
      case 401:
        return { success: false, error: "invalid_token" };
      case 429:
        return { success: false, error: "rate_limited" };
      case 503:
        return { success: false, error: "unavailable" };
      default:
        return { success: false, error: "unknown_error" };
    }
  }
}
