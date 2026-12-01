import type { Token } from "../api/Token";

export type SidequestLookup = {
  ipAddress: string;
  userId?: string;
  method: "GET" | "HEAD" | "POST";
  path: string;
};

export type SidequestSubmission = {
  ipAddress: string;
  continuationId: string;
  bodyFields: Record<string, string>;
};

export type SidequestDecoy = {
  kind: "decoy";
  status: number;
  headers: Record<string, string>;
  bodyBase64?: string;
};

export type SidequestForm = {
  kind: "form";
  continuationId: string;
  challengeHash: string;
  bodyFields: string[];
};

export type SidequestResponse = SidequestDecoy | SidequestForm;

export interface SidequestAPI {
  getConfig(token: Token, timeoutInMS: number): Promise<unknown>;
  lookup(
    token: Token,
    lookup: SidequestLookup,
    timeoutInMS: number
  ): Promise<unknown>;
  submit(
    token: Token,
    submission: SidequestSubmission,
    timeoutInMS: number
  ): Promise<unknown>;
}
