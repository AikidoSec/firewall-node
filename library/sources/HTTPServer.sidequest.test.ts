import * as t from "tap";
import { setTimeout } from "node:timers/promises";
import * as net from "net";
import type { AddressInfo } from "net";
import { Token } from "../agent/api/Token";
import { createTestAgent } from "../helpers/createTestAgent";
import type { SidequestAPI } from "../agent/sidequest/SidequestAPI";
import { HTTPServer } from "./HTTPServer";

const seenPaths: string[] = [];

const api: SidequestAPI = {
  getConfig: async () => ({
    updatedAt: 1796040000000,
    enabled: true,
    sidequestIPs: ["127.0.0.1", "::1", "::ffff:127.0.0.1"],
    responseTimeoutMs: 500,
    maxBodySizeBytes: 4096,
    maxInflightRequests: 100,
  }),
  getDecoy: async (_token, req) => {
    seenPaths.push(req.path);
    return req.path === "/decoy"
      ? {
          kind: "decoy",
          status: 202,
          headers: {},
          bodyBase64: Buffer.from("decoy").toString("base64"),
        }
      : undefined;
  },
  submitForm: async () => undefined,
};

const agent = createTestAgent({ token: new Token("123"), sidequestAPI: api });
agent.start([new HTTPServer()]);

function rawRequest(port: number, target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () =>
      socket.write(
        `GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`
      )
    );
    let data = "";
    socket.on("data", (chunk) => (data += chunk));
    socket.on("end", () => resolve(data));
    socket.on("error", reject);
  });
}

t.test("sidequest decoys with node http", async (t) => {
  for (let i = 0; i < 50; i++) {
    if (agent.getSidequest()?.isSidequestIP("127.0.0.1")) {
      break;
    }
    await setTimeout(50);
  }

  const { createServer } = require("http");
  const server = createServer((_req: unknown, res: any) => res.end("real"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  t.teardown(() => {
    server.close();
    agent.getSidequest()?.stop();
  });

  t.test("origin-form target gets the decoy", async (t) => {
    const response = await rawRequest(port, "/decoy");
    t.match(response, /^HTTP\/1\.1 202/);
    t.ok(response.endsWith("decoy"));
  });

  t.test("absolute-form target gets the decoy", async (t) => {
    seenPaths.length = 0;
    const response = await rawRequest(port, "http://localhost/decoy?a=1");
    t.match(response, /^HTTP\/1\.1 202/);
    t.ok(response.endsWith("decoy"));
    t.same(seenPaths, ["/decoy"]);
  });

  t.test("path is sent raw, without decoding", async (t) => {
    seenPaths.length = 0;
    await rawRequest(port, "/a%2Fb/%64ecoy?x=%20");
    await rawRequest(port, "http://localhost/A%2fB#frag");
    t.same(seenPaths, ["/a%2Fb/%64ecoy", "/A%2fB"]);
  });

  t.test("absolute-form target without path is not looked up", async (t) => {
    seenPaths.length = 0;
    const response = await rawRequest(port, "http://localhost");
    t.ok(response.endsWith("real"));
    t.same(seenPaths, []);
  });
});
