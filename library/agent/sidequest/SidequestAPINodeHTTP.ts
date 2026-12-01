import { createSafeObject } from "../../helpers/createSafeObject";
import { fetch } from "../../helpers/fetch";
import type { Token } from "../api/Token";
import { getAPIURL } from "../getAPIURL";
import { getCommonAgentHeaders } from "../getCommonAgentHeaders";
import type {
  SidequestAPI,
  SidequestLookup,
  SidequestSubmission,
} from "./SidequestAPI";

const MAX_RESPONSE_SIZE = 2 * 1024 * 1024;

async function request(
  token: Token,
  method: "GET" | "POST",
  route: "config" | "response" | "submit",
  payload: unknown,
  timeoutInMS: number
): Promise<unknown> {
  const { statusCode, body } = await fetch({
    url: new URL(`${getAPIURL().toString()}api/runtime/sidequest/${route}`),
    method,
    headers: createSafeObject(
      getCommonAgentHeaders(),
      { Authorization: token.asString() },
      payload === undefined ? {} : { "Content-Type": "application/json" }
    ),
    body: payload === undefined ? "" : JSON.stringify(payload),
    timeoutInMS,
  });

  if (statusCode === 204) {
    return undefined;
  }

  if (statusCode !== 200) {
    throw new Error(`Invalid Sidequest response status (${statusCode})`);
  }

  if (body.length > MAX_RESPONSE_SIZE) {
    throw new Error("Sidequest response too large");
  }

  return JSON.parse(body);
}

export class SidequestAPINodeHTTP implements SidequestAPI {
  getConfig(token: Token, timeoutInMS: number): Promise<unknown> {
    return request(token, "GET", "config", undefined, timeoutInMS);
  }

  lookup(
    token: Token,
    lookup: SidequestLookup,
    timeoutInMS: number
  ): Promise<unknown> {
    return request(token, "POST", "response", lookup, timeoutInMS);
  }

  submit(
    token: Token,
    submission: SidequestSubmission,
    timeoutInMS: number
  ): Promise<unknown> {
    return request(token, "POST", "submit", submission, timeoutInMS);
  }
}
