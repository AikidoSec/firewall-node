import { type AgentOptions, Agent as HTTPAgent, globalAgent } from "http";
import { Agent as HTTPSAgent } from "https";
import { createSafeObject } from "../../helpers/createSafeObject";
import { fetch } from "../../helpers/fetch";
import type { Token } from "../api/Token";
import { getAPIURL } from "../getAPIURL";
import { getCommonAgentHeaders } from "../getCommonAgentHeaders";
import type { SidequestAPI } from "./SidequestAPI";

const agentOptions: AgentOptions = {
  keepAlive: true,
  timeout: 10 * 1000,
  proxyEnv: (globalAgent as { options?: AgentOptions }).options?.proxyEnv,
};
const httpAgent = new HTTPAgent(agentOptions);
const httpsAgent = new HTTPSAgent(agentOptions);

export class SidequestAPINodeHTTP implements SidequestAPI {
  async getConfig(token: Token, timeoutInMS: number): Promise<unknown> {
    const url = new URL(
      `${getAPIURL().toString()}api/runtime/sidequest/config`
    );
    const { statusCode, body } = await fetch({
      url,
      method: "GET",
      headers: createSafeObject(getCommonAgentHeaders(), {
        Authorization: token.asString(),
      }),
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
}
