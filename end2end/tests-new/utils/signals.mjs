import { timeout } from "./timeout.mjs";

export const testServerUrl = "http://localhost:5874";

export async function enableSidequest(token) {
  await fetch(`${testServerUrl}/api/runtime/sidequest/fixture`, {
    method: "POST",
    headers: { Authorization: token, "Content-Type": "application/json" },
    body: JSON.stringify({
      config: {
        enabled: true,
        sidequestIPs: [],
        responseTimeoutMs: 300,
        maxBodySizeBytes: 1024,
        maxInflightRequests: 100,
      },
      lookupResponses: [],
      submitResponses: [],
    }),
  });
}

export async function getBatches(token) {
  const response = await fetch(`${testServerUrl}/api/runtime/signals`, {
    headers: { Authorization: token },
    signal: AbortSignal.timeout(5000),
  });
  return await response.json();
}

export async function waitForSignals(token, count, type) {
  const deadline = Date.now() + 10000;

  while (Date.now() < deadline) {
    const batches = await getBatches(token);
    const signals = batches
      .flatMap((batch) => batch.signals)
      .filter((signal) => !type || signal.type === type);

    if (signals.length >= count) {
      return batches;
    }

    await timeout(100);
  }

  throw new Error("Timed out waiting for signals");
}
