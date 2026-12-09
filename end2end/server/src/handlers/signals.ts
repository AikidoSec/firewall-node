import type { Response } from "express";
import {
  captureSignals as capture,
  listSignals as list,
} from "../zen/signals.ts";
import type { ZenRequest } from "../types.ts";

export function captureSignals(req: ZenRequest, res: Response) {
  if (!req.zenApp) {
    throw new Error("App is missing");
  }

  capture(req.body, req.zenApp);

  res.json({ success: true });
}

export function listSignals(req: ZenRequest, res: Response) {
  if (!req.zenApp) {
    throw new Error("App is missing");
  }

  res.json(list(req.zenApp));
}
