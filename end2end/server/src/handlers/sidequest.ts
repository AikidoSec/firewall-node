import type { Express } from "express";
import { checkToken } from "../middleware/checkToken.ts";
import type { ZenRequest } from "../types.ts";
import type { App } from "../zen/apps.ts";

type SidequestFixture = {
  config: {
    enabled: boolean;
    sidequestIPs: string[];
  };
};

const fixtures = new WeakMap<
  App,
  {
    fixture: SidequestFixture;
    updatedAt: number;
  }
>();

export function registerSidequest(app: Express) {
  app.post(
    "/api/runtime/sidequest/fixture",
    checkToken,
    (req: ZenRequest, res) => {
      fixtures.set(req.zenApp!, {
        fixture: req.body,
        updatedAt: Date.now(),
      });
      res.status(204).end();
    }
  );

  app.get(
    "/api/runtime/sidequest/config",
    checkToken,
    (req: ZenRequest, res) => {
      const state = fixtures.get(req.zenApp!);
      if (!state) {
        res.status(204).end();
        return;
      }
      res.json({ ...state.fixture.config, updatedAt: state.updatedAt });
    }
  );
}
