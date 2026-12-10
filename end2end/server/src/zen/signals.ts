import type { App } from "./apps.ts";

const batches = new Map();

export function captureSignals(batch: unknown, app: App) {
  if (!batches.has(app.id)) {
    batches.set(app.id, []);
  }

  batches.get(app.id).push(batch);
}

export function listSignals(app: App) {
  return batches.get(app.id) || [];
}
