import { type AgentOptions, Agent as HTTPAgent, globalAgent } from "http";
import { Agent as HTTPSAgent } from "https";
import { createSafeObject } from "../../helpers/createSafeObject";
import { fetch } from "../../helpers/fetch";
import type { Token } from "../api/Token";
import { getAPIURL } from "../getAPIURL";
import { getCommonAgentHeaders } from "../getCommonAgentHeaders";
import type {
  SidequestAPI,
  DecoyRequest,
  FormSubmission,
} from "./SidequestAPI";

const agentOptions: AgentOptions = {
  keepAlive: true,
  timeout: 10 * 1000,
  proxyEnv: (globalAgent as { options?: AgentOptions }).options?.proxyEnv,
};
const httpAgent = new HTTPAgent(agentOptions);
const httpsAgent = new HTTPSAgent(agentOptions);

async function request(
  token: Token,
  method: "GET" | "POST",
  route: "config" | "response" | "submit",
  payload: unknown,
  timeoutInMS: number
): Promise<unknown> {
  const url = new URL(
    `${getAPIURL().toString()}api/runtime/sidequest/${route}`
  );
  const { statusCode, body } = await fetch({
    url,
    method,
    headers: createSafeObject(
      getCommonAgentHeaders(),
      { Authorization: token.asString() },
      payload === undefined ? {} : { "Content-Type": "application/json" }
    ),
    body: payload === undefined ? "" : JSON.stringify(payload),
    timeoutInMS,
    agent: url.protocol === "https:" ? httpsAgent : httpAgent,
  });

  if (statusCode === 204) {
    return undefined;
  }

  if (statusCode !== 200) {
    throw new Error(`Invalid Sidequest response status (${statusCode})`);
  }

  return JSON.parse(body);
}

export class SidequestAPINodeHTTP implements SidequestAPI {
  getConfig(token: Token, timeoutInMS: number): Promise<unknown> {
    return request(token, "GET", "config", undefined, timeoutInMS);
  }

  getDecoy(
    token: Token,
    decoyRequest: DecoyRequest,
    timeoutInMS: number
  ): Promise<unknown> {
    return request(token, "POST", "response", decoyRequest, timeoutInMS);
  }

  submitForm(
    token: Token,
    submission: FormSubmission,
    timeoutInMS: number
  ): Promise<unknown> {
    return request(token, "POST", "submit", submission, timeoutInMS);
  }
}
