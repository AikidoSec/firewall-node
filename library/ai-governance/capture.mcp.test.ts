process.env.AIKIDO_FEATURE_AI_NETWORK_CAPTURE = "true";

import * as t from "tap";
import type { AddressInfo } from "net";
import { ReportingAPIForTesting } from "../agent/api/ReportingAPIForTesting";
import { Token } from "../agent/api/Token";
import { startTestAgent } from "../helpers/startTestAgent";
import { Fetch } from "../sinks/Fetch";
import { HTTPRequest } from "../sinks/HTTPRequest";
import { Undici } from "../sinks/Undici";
import { isAIProviderTrafficCaptureEnabled } from "./isAIProviderTrafficCaptureEnabled";

t.test(
  "reports MCP destinations once per heartbeat using only HTTP headers",
  {
    skip:
      !isAIProviderTrafficCaptureEnabled() &&
      "Needs AI network capture support",
  },
  async (t) => {
    const api = new ReportingAPIForTesting();
    const agent = startTestAgent({
      api,
      token: new Token("123"),
      wrappers: [new HTTPRequest(), new Undici(), new Fetch()],
      rewrite: {},
    });
    const http = await import("http");
    const server = http.createServer((req, res) => {
      res.writeHead(req.url === "/error" ? 400 : 202).end();
    });
    t.teardown(
      () => new Promise<void>((resolve) => server.close(() => resolve()))
    );
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const { port } = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${port}`;
    const headers = { "MCP-Protocol-Version": "2026-07-28" };
    async function reportedServers() {
      api.clear();
      await agent.flushStats(1000);
      return api.getEvents().find((event) => event.type === "heartbeat")
        ?.mcpServers;
    }

    await fetch(`${origin}/mcp`, { method: "POST" });
    await (await fetch(`${origin}/error`, { method: "POST", headers })).text();
    t.same(await reportedServers(), []);

    await new Promise<void>((resolve, reject) => {
      http
        .request(
          `http://user:password@127.0.0.1:${port}/rpc?private=value#fragment`,
          { method: "POST", headers },
          (res) => {
            res.resume().on("end", resolve).on("error", reject);
          }
        )
        .on("error", reject)
        .end();
    });
    t.same(
      await reportedServers(),
      [{ url: origin }],
      "node:http reports only the origin"
    );

    for (const path of ["/rpc/docs?x=1", "/rpc/search"]) {
      await fetch(`${origin}${path}`, { method: "POST", headers });
    }
    t.same(
      await reportedServers(),
      [{ url: origin }],
      "fetch deduplicates by origin"
    );
    t.same(await reportedServers(), []);
  }
);
