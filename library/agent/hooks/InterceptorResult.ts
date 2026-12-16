import { isPlainObject } from "../../helpers/isPlainObject";
import type { PathPart } from "../../helpers/attackPath";
import { Kind } from "../Attack";
import { Source } from "../Source";

export type BlockOutboundConnectionResult = {
  operation: string;
  hostname: string;
};

export type AttackResult = {
  operation: string;
  kind: Kind;
  source: Source;
  pathsToPayload: PathPart[][];
  metadata: Record<string, string>;
  payload: unknown;
};

export type IdorViolationResult = {
  idorViolation: true;
  message: string;
  // Attack that was detected in the same query, but not blocked (detection-only mode)
  // It still needs to be reported before throwing the IDOR violation
  attack?: AttackResult;
};

export type InterceptorResult =
  | AttackResult
  | BlockOutboundConnectionResult
  | IdorViolationResult
  | void;

export function isBlockOutboundConnectionResult(
  result: InterceptorResult
): result is BlockOutboundConnectionResult {
  return isPlainObject(result) && "hostname" in result;
}

export function isAttackResult(
  result: InterceptorResult
): result is AttackResult {
  return isPlainObject(result) && "kind" in result;
}

export function isIdorViolationResult(
  result: InterceptorResult
): result is IdorViolationResult {
  return isPlainObject(result) && "idorViolation" in result;
}
