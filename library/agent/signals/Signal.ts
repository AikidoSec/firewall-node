import type { User } from "../api/Event";

export type SignalRequest = {
  ipAddress: string;
  method?: string;
  userAgent?: string;
  source: string;
  route?: string;
};

export type ErrorSignalMetadata = {
  errorType?: string;
  message?: string;
  stackTrace?: string;
};

export type ErrorSignal = {
  type: "error";
  time: number; // Unix timestamp in milliseconds
  request: SignalRequest;
  user?: User;
  metadata: ErrorSignalMetadata;
};

export type Signal = ErrorSignal;

export type SignalsAgentInfo = {
  library: string;
  version: string;
  dryMode: boolean;
  hostname: string;
  ipAddress: string;
};

export type SignalsBatch = {
  agent: SignalsAgentInfo;
  signals: Signal[];
};
