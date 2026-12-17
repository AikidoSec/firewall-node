import * as t from "tap";
import { getPathsToPayload } from "../helpers/attackPath";
import { isDataRedactionConfig, redactAttackEvent } from "./DataRedaction";
import type { AgentInfo } from "./api/Event";

const agent: AgentInfo = {
  dryMode: false,
  hostname: "test",
  version: "0.0.0",
  library: "firewall-node",
  packages: {},
  ipAddress: "127.0.0.1",
  preventedPrototypePollution: false,
  incompatiblePackages: { prototypePollution: {} },
  os: { name: "linux", version: "test" },
  platform: { version: "24.0.0", arch: "arm64" },
  nodeEnv: "test",
  serverless: false,
  stack: [],
};

const config = {
  fieldNames: { contains: ["Credential"], exact: ["connect.sid"] },
};

const payload = "example";
const metadata = { sql: "SELECT 'transformed-example'", dialect: "PostgreSQL" };

t.test(
  "redacts only when a named part of the reported path matches",
  async (t) => {
    const cases = [
      {
        name: "case-insensitive substring match on a parent",
        input: { userCREDENTIALS: { value: payload } },
        path: ".userCREDENTIALS.value",
        redact: true,
      },
      {
        name: "URL-decoded value keeps its original field name",
        input: { credentials: "ex%2561mple" },
        path: ".credentials",
        redact: true,
      },
      {
        name: "literal dotted cookie name",
        input: { "Connect.SID": payload },
        path: ".Connect.SID",
        redact: true,
      },
      {
        name: "same display path with separate JSON keys",
        input: { Connect: { SID: payload } },
        path: ".Connect.SID",
        redact: false,
      },
      {
        name: "matching name on a different occurrence of the payload",
        input: { value: payload, credentials: payload },
        path: ".value",
        redact: false,
      },
      {
        name: "unnamed input",
        input: payload,
        path: ".",
        redact: false,
      },
    ];

    for (const item of cases) {
      await t.test(item.name, async (t) => {
        const event = redactAttackEvent(config, {
          type: "detected_attack",
          time: 0,
          agent,
          request: undefined,
          attack: {
            kind: "sql_injection",
            operation: "pg.query",
            module: "pg",
            blocked: false,
            source: "body",
            path: getPathsToPayload(payload, item.input)[0],
            stack: "",
            payload,
            metadata,
            user: undefined,
          },
        });

        t.match(event.attack, {
          path: item.path,
          payload: item.redact ? "[redacted]" : JSON.stringify(payload),
          metadata: item.redact
            ? { sql: "[redacted]", dialect: "PostgreSQL" }
            : metadata,
        });
      });
    }
  }
);

t.test("validates nested field-name rules", async (t) => {
  t.ok(isDataRedactionConfig(config));
  t.notOk(isDataRedactionConfig(config.fieldNames));
  t.notOk(
    isDataRedactionConfig({
      fieldNames: { contains: ["credential", ""], exact: [] },
    })
  );
});
