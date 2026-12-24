import type { Context } from "../../agent/Context";
import type { WebScanEvidence } from "../../agent/signals/Signal";
import {
  getDangerousPathKeyword,
  getDangerousQueryKeywords,
} from "./queryParamsContainDangerousPayload";
import { getWebScanMethodPattern } from "./isWebScanMethod";
import { getWebScanPathPattern } from "./isWebScanPath";

export function getWebScanEvidence(
  context: Context,
  statusCode: number
): WebScanEvidence[] {
  const evidence: WebScanEvidence[] = [];

  if (context.method) {
    const pattern = getWebScanMethodPattern(context.method);
    if (pattern) {
      evidence.push({ location: "method", pattern });
    }
  }

  if (context.route) {
    const routePattern = getWebScanPathPattern(context.route, statusCode);
    if (routePattern) {
      evidence.push({ location: "path", pattern: routePattern });
    }
  }

  const pathKeyword = getDangerousPathKeyword(context);
  if (pathKeyword) {
    evidence.push({ location: "path", pattern: pathKeyword });
  }

  for (const pattern of getDangerousQueryKeywords(context)) {
    evidence.push({ location: "query", pattern });
  }

  return evidence;
}
