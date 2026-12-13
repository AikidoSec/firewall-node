import { Agent } from "../agent/Agent";
import { setInstance } from "../agent/AgentSingleton";
import type { FetchListsAPI } from "../agent/api/FetchListsAPI";
import { FetchListsAPIForTesting } from "../agent/api/FetchListsAPIForTesting";
import type { ReportingAPI } from "../agent/api/ReportingAPI";
import { ReportingAPIForTesting } from "../agent/api/ReportingAPIForTesting";
import type { Token } from "../agent/api/Token";
import type { Logger } from "../agent/logger/Logger";
import { LoggerNoop } from "../agent/logger/LoggerNoop";
import type { SidequestAPI } from "../agent/sidequest/SidequestAPI";
import { SidequestAPIForTesting } from "../agent/sidequest/SidequestAPIForTesting";
import type { SignalsAPI } from "../agent/signals/SignalsAPI";
import { SignalsAPIForTesting } from "../agent/signals/SignalsAPIForTesting";
import { wrap } from "./wrap";

/**
 * Create a test agent for testing purposes
 */
// oxlint-disable-next-line eslint/complexity
export function createTestAgent(opts?: {
  block?: boolean;
  logger?: Logger;
  api?: ReportingAPI;
  token?: Token;
  serverless?: string;
  suppressConsoleLog?: boolean;
  fetchListsAPI?: FetchListsAPI;
  sidequestAPI?: SidequestAPI;
  signalsAPI?: SignalsAPI;
}) {
  if (opts?.suppressConsoleLog ?? true) {
    wrap(console, "log", function log() {
      return function log() {};
    });
  }

  const agent = new Agent(
    opts?.block ?? true,
    opts?.logger ?? new LoggerNoop(),
    opts?.api ?? new ReportingAPIForTesting(),
    opts?.token, // Defaults to undefined
    opts?.serverless, // Defaults to undefined
    false, // During tests this is controlled by the AIKIDO_TEST_NEW_INSTRUMENTATION env var
    opts?.fetchListsAPI ?? new FetchListsAPIForTesting(),
    opts?.sidequestAPI ?? new SidequestAPIForTesting(),
    opts?.signalsAPI ?? new SignalsAPIForTesting()
  );

  setInstance(agent);

  return agent;
}
