import { createSafeObject } from "../../helpers/createSafeObject";
import type { Context } from "../Context";
import type { WebScanEvidence, WebScanSignal } from "./Signal";

const MAX_PATH_LENGTH = 2048;

export function buildWebScanSignal(
  context: Context,
  statusCode: number,
  evidence: WebScanEvidence[]
): WebScanSignal | undefined {
  if (
    !context.remoteAddress ||
    typeof context.route !== "string" ||
    !context.route ||
    !Number.isInteger(statusCode) ||
    statusCode < 100 ||
    statusCode > 599
  ) {
    return undefined;
  }

  // Report each distinct location and pattern pair once
  const seen = new Set<string>();
  const uniqueEvidence: WebScanEvidence[] = [];
  for (const item of evidence) {
    const key = `${item.location}\0${item.pattern}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueEvidence.push(
        createSafeObject({ location: item.location, pattern: item.pattern })
      );
    }
  }

  if (uniqueEvidence.length === 0) {
    return undefined;
  }

  const signal: WebScanSignal = createSafeObject({
    type: "web_scan",
    time: Date.now(),
    request: createSafeObject({
      ipAddress: context.remoteAddress,
      source: context.source,
      route: context.route,
    }),
    metadata: createSafeObject({
      path: context.route.substring(0, MAX_PATH_LENGTH),
      statusCode: String(statusCode),
      evidence: uniqueEvidence,
    }),
  });

  if (typeof context.method === "string" && context.method) {
    signal.request.method = context.method;
  }

  const userAgent = context.headers ? context.headers["user-agent"] : undefined;
  if (typeof userAgent === "string") {
    signal.request.userAgent = userAgent;
  }

  if (typeof context.user === "object" && context.user !== null) {
    signal.user = context.user;
  }

  return signal;
}
