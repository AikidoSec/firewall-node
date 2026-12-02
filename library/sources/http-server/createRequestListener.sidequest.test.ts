import { EventEmitter, once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import * as t from "tap";
import { Token } from "../../agent/api/Token";
import { LoggerNoop } from "../../agent/logger/LoggerNoop";
import { Sidequest } from "../../agent/sidequest/Sidequest";
import { createTestAgent } from "../../helpers/createTestAgent";
import { fetch } from "../../helpers/fetch";
import { createRequestListener } from "./createRequestListener";

t.test("it skips Sidequest while all request slots are in use", async (t) => {
  const events = new EventEmitter();
  let finishLookup!: () => void;
  const pendingLookup = new Promise<void>((resolve) => {
    finishLookup = resolve;
  });
  const sidequest = new Sidequest(new Token("123"), new LoggerNoop(), {
    getConfig: () =>
      Promise.resolve({
        updatedAt: 1,
        enabled: true,
        sidequestIPs: ["127.0.0.1"],
        responseTimeoutMs: 1000,
        maxBodySizeBytes: 4096,
        maxInflightRequests: 1,
      }),
    lookup: (_token, { path }) => {
      if (path === "/pending") {
        events.emit("lookup");
        return pendingLookup;
      }
      return Promise.resolve({ kind: "decoy", status: 202 });
    },
    submit: () => Promise.resolve(undefined),
  });
  await sidequest.refresh();

  const agent = createTestAgent();
  agent.getSidequest = () => sidequest;
  const server = createServer(
    createRequestListener(
      (_req: unknown, res: ServerResponse) => {
        res.statusCode = 201;
        res.end();
      },
      "http",
      agent
    )
  );
  t.teardown(() => {
    server.close();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const send = (path: string) =>
    fetch({
      url: new URL(path, `http://127.0.0.1:${port}`),
      timeoutInMS: 2000,
    });

  const started = once(events, "lookup");
  const pending = send("/pending");
  try {
    await Promise.race([started, pending]);
    t.equal((await send("/decoy")).statusCode, 201);
  } finally {
    finishLookup();
  }
  t.equal((await pending).statusCode, 201);
  t.equal((await send("/decoy")).statusCode, 202);
});
