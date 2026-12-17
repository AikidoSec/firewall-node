/* oxlint-disable no-console */

import * as t from "tap";
import Zen from "../../index";
import { runWithContext } from "../Context";
import { Path } from "../../sinks/Path";
import { createTestAgent } from "../../helpers/createTestAgent";
import { ReportingAPIForTesting } from "../api/ReportingAPIForTesting";
import { Token } from "../api/Token";

t.test(
  "withoutInspection warns once and returns non-functions unchanged",
  (t) => {
    const originalWarn = console.warn;
    const warnings: string[] = [];
    console.warn = (message: string) => warnings.push(message);

    try {
      const value = {};
      // @ts-expect-error Testing invalid input from JavaScript
      t.equal(Zen.withoutInspection(value), value);
      // @ts-expect-error Testing invalid input from JavaScript
      t.equal(Zen.withoutInspection(null), null);
      t.equal(warnings.length, 1);
      t.match(warnings[0], "Expected a function");
    } finally {
      console.warn = originalWarn;
    }
    t.end();
  }
);

t.test(
  "withoutInspection skips attack checks without suppressing custom events",
  async (t) => {
    const api = new ReportingAPIForTesting();
    const agent = createTestAgent({ api, token: new Token("test-token") });
    agent.start([new Path()]);

    const { resolve } = require("path") as typeof import("path");
    const relativePath = "../test.txt";
    const resolvePath = () => resolve(__dirname, relativePath);
    const expected = resolvePath();

    await runWithContext(
      {
        url: undefined,
        method: undefined,
        query: {},
        headers: {},
        routeParams: undefined,
        remoteAddress: undefined,
        body: { file: relativePath },
        cookies: {},
        source: "express",
        route: undefined,
      },
      async () => {
        t.equal(Zen.withoutInspection(resolvePath), expected);

        const pending = Zen.withoutInspection(async () => {
          await Promise.resolve();
          Zen.track("resolved-file");
          return resolvePath();
        });

        t.throws(resolvePath, /Zen has blocked a path traversal attack/);
        t.equal(await pending, expected);
        t.throws(resolvePath, /Zen has blocked a path traversal attack/);

        const customEvents = api
          .getEvents()
          .filter((event) => event.type === "custom");
        t.match(customEvents, [{ name: "resolved-file" }]);
        t.equal(customEvents.length, 1);
        t.equal(
          agent.getInspectionStatistics().getStats().requests.attacksDetected
            .total,
          2
        );
      }
    );
  }
);
