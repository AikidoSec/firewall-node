import type { Token } from "../api/Token";

export type DecoyRequest = {
  ipAddress: string;
  userId?: string;
  method: string;
  path: string;
};

export type FormSubmission = {
  ipAddress: string;
  continuationId: string;
  bodyFields: Record<string, string | boolean | number>;
};

export type Decoy = {
  kind: "decoy";
  status: number;
  headers: Record<string, string>;
  bodyBase64?: string;
};

// The request posts a form from an earlier decoy
// Send these body fields to the backend to get the decoy that comes next
export type FormFieldsRequest = {
  kind: "form";
  continuationId: string;
  bodyFields: string[];
};

export type SidequestAction = Decoy | FormFieldsRequest;

export interface SidequestAPI {
  getConfig(token: Token, timeoutInMS: number): Promise<unknown>;
  getDecoy(
    token: Token,
    request: DecoyRequest,
    timeoutInMS: number
  ): Promise<unknown>;
  submitForm(
    token: Token,
    submission: FormSubmission,
    timeoutInMS: number
  ): Promise<unknown>;
}
