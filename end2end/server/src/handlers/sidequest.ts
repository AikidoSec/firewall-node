import type { Express } from "express";
import { checkToken } from "../middleware/checkToken.ts";
import type { ZenRequest } from "../types.ts";
import type { App } from "../zen/apps.ts";

type SidequestFixture = {
  config: {
    enabled: boolean;
    sidequestIPs: string[];
    responseTimeoutMs: number;
    maxBodySizeBytes: number;
    maxInflightRequests: number;
  };
  lookupResponses: {
    path: string;
    method: string;
    response: object | "timeout";
  }[];
  submitResponses: {
    continuationId: string;
    expectedBodyFields?: Record<string, string>;
    response: object;
  }[];
};

const fixtures = new WeakMap<
  App,
  {
    fixture: SidequestFixture;
    updatedAt: number;
    lookups: unknown[];
    submissions: unknown[];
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
        lookups: [],
        submissions: [],
      });
      res.status(204).end();
    }
  );

  app.get(
    "/api/runtime/sidequest/fixture",
    checkToken,
    (req: ZenRequest, res) => {
      const state = fixtures.get(req.zenApp!);
      if (!state) {
        res.status(404).end();
        return;
      }
      res.json({ lookups: state.lookups, submissions: state.submissions });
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

  app.post(
    "/api/runtime/sidequest/response",
    checkToken,
    (req: ZenRequest, res) => {
      const state = fixtures.get(req.zenApp!);
      state?.lookups.push(req.body);
      const match = state?.fixture.lookupResponses.find(
        ({ path, method }) =>
          path === req.body.path && method === req.body.method
      );
      if (match?.response === "timeout") {
        return;
      }
      if (!match) {
        res.status(204).end();
        return;
      }
      res.json(match.response);
    }
  );

  app.post(
    "/api/runtime/sidequest/submit",
    checkToken,
    (req: ZenRequest, res) => {
      const state = fixtures.get(req.zenApp!);
      state?.submissions.push(req.body);
      const match = state?.fixture.submitResponses.find(
        ({ continuationId, expectedBodyFields = {} }) => {
          if (continuationId !== req.body.continuationId) {
            return false;
          }
          for (const [name, value] of Object.entries(expectedBodyFields)) {
            if (req.body.bodyFields?.[name] !== value) {
              return false;
            }
          }
          return true;
        }
      );
      if (!match) {
        res.status(204).end();
        return;
      }
      res.json(match.response);
    }
  );
}
