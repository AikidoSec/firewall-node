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

export type WebScanEvidence = {
  location: "path" | "method" | "query";
  pattern: string;
};

export type WebScanSignalMetadata = {
  path: string;
  statusCode: string;
  evidence: WebScanEvidence[];
};

export type WebScanSignal = {
  type: "web_scan";
  time: number; // Unix timestamp in milliseconds
  request: SignalRequest;
  user?: User;
  metadata: WebScanSignalMetadata;
};

export type Signal = ErrorSignal | WebScanSignal;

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
