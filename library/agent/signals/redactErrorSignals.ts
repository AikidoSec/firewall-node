import { redactText } from "../../helpers/betterleaks";
import { createSafeObject } from "../../helpers/createSafeObject";
import type { ErrorSignal, ErrorSignalMetadata } from "./Signal";

const fields = ["errorType", "message", "stackTrace"] as const;

export async function redactErrorSignals(
  signals: ErrorSignal[]
): Promise<ErrorSignal[]> {
  const ready: ErrorSignal[] = [];
  for (const signal of signals) {
    const metadata: ErrorSignalMetadata = createSafeObject({});
    for (const field of fields) {
      const text = Object.hasOwn(signal.metadata, field)
        ? signal.metadata[field]
        : undefined;
      if (!text) {
        continue;
      }
      try {
        const redacted = await redactText(text);
        if (redacted) {
          metadata[field] = redacted;
        }
      } catch {
        continue;
      }
    }
    if (metadata.errorType || metadata.message || metadata.stackTrace) {
      ready.push(createSafeObject(signal, { metadata }));
    }
  }
  return ready;
}
