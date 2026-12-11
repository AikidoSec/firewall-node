import { Token } from "../agent/api/Token";
import { getMajorNodeVersion } from "../helpers/getNodeVersion";
import * as t from "tap";
import { ReportingAPIForTesting } from "../agent/api/ReportingAPIForTesting";
import { getContext } from "../agent/Context";
import { fetch } from "../helpers/fetch";
import { shouldBlockRequest } from "../middleware/shouldBlockRequest";
import { HTTPServer } from "./HTTPServer";
import { createTestAgent } from "../helpers/createTestAgent";
import { mkdtemp, writeFile, unlink } from "fs/promises";
import { exec } from "child_process";
import { promisify } from "util";
import { setTimeout as sleep } from "timers/promises";
import { isEsmUnitTest } from "../helpers/isEsmUnitTest";
import { FileSystem } from "../sinks/FileSystem";
import { Path } from "../sinks/Path";
import { FetchListsAPIForTesting } from "../agent/api/FetchListsAPIForTesting";
import { channel } from "node:diagnostics_channel";
import type { AddressInfo } from "net";
import { Readable } from "stream";
import { text } from "node:stream/consumers";
const execAsync = promisify(exec);

// Before require("http")
const api = new ReportingAPIForTesting({
  success: true,
  configUpdatedAt: 0,
  allowedIPAddresses: [],
  blockedUserIds: [],
  endpoints: [
    {
      route: "/rate-limited",
      method: "GET",
      forceProtectionOff: false,
      allowedIPAddresses: [],
      rateLimiting: {
        enabled: true,
        maxRequests: 2,
        windowSizeInMS: 60 * 60 * 1000,
      },
    },
    {
      route: "/ip-allowed",
      method: "GET",
      forceProtectionOff: false,
      allowedIPAddresses: ["8.8.8.8"],
      // @ts-expect-error Testing
      rateLimiting: undefined,
    },
    {
      route: "/routes/*",
      method: "*",
      forceProtectionOff: false,
      allowedIPAddresses: [],
      rateLimiting: {
        enabled: true,
        maxRequests: 2,
        windowSizeInMS: 60 * 60 * 1000,
      },
    },
  ],
  heartbeatIntervalInMS: 10 * 60 * 1000,
});

const mockedFetchListAPI = new FetchListsAPIForTesting({
  allowedIPAddresses: [],
  blockedIPAddresses: [
    {
      key: "geoip/Belgium;be",
      source: "geoip",
      ips: ["9.9.9.9"],
      description: "geo restrictions",
    },
    {
      key: "tor/exit_nodes",
      source: "tor",
      ips: ["9.9.9.9", "5.6.7.90"],
      description: "tor usage",
    },
    {
      key: "asn/Example Networks; Europe;64500",
      source: "asn",
      ips: ["5.6.7.91"],
      description: "network restrictions",
    },
  ],
  blockedUserAgents: "",
  monitoredUserAgents: "",
  monitoredIPAddresses: [
    {
      key: "monitored_list",
      source: "test",
      ips: ["5.6.7.89"],
      description: "monitored IPs",
    },
  ],
  userAgentDetails: [],
});

const agent = createTestAgent({
  token: new Token("123"),
  api,
  fetchListsAPI: mockedFetchListAPI,
});
agent.start([new HTTPServer(), new FileSystem(), new Path()]);

t.setTimeout(30 * 1000);

const { join } = require("path") as typeof import("path");

t.beforeEach(() => {
  delete process.env.AIKIDO_MAX_BODY_SIZE_MB;
  delete process.env.NODE_ENV;
  delete process.env.NEXT_DEPLOYMENT_ID;
});

const http = require("http") as typeof import("http");
const https = require("https") as typeof import("https");
const { readFileSync } = require("fs") as typeof import("fs");
const path = require("path") as typeof import("path");

t.test("it wraps the createServer function of http module", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3314, () => {
      fetch({
        url: new URL("http://localhost:3314"),
        method: "GET",
        headers: {},
        timeoutInMS: 500,
        agent: new http.Agent({ keepAlive: false }),
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context, {
          url: "/",
          method: "GET",
          headers: { host: "localhost:3314", connection: "close" },
          query: {},
          route: "/",
          source: "http.createServer",
          routeParams: {},
          cookies: {},
          isBehindTrustedProxy: true,
          remoteAddress:
            getMajorNodeVersion() === 16 ? "::ffff:127.0.0.1" : "::1",
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it wraps the createServer function of https module", async () => {
  const { readFileSync } = require("fs");
  const path = require("path");

  // Otherwise, the self-signed certificate will be rejected
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

  const server = https.createServer(
    {
      key: readFileSync(path.resolve(__dirname, "fixtures/key.pem")),
      cert: readFileSync(path.resolve(__dirname, "fixtures/cert.pem")),
    },
    (req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(getContext()));
    }
  );

  await new Promise<void>((resolve) => {
    server.listen(3315, () => {
      fetch({
        url: new URL("https://localhost:3315"),
        method: "GET",
        headers: {},
        timeoutInMS: 500,
        agent: new https.Agent({ keepAlive: false }),
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context, {
          url: "/",
          method: "GET",
          headers: { host: "localhost:3315", connection: "close" },
          query: {},
          route: "/",
          source: "https.createServer",
          routeParams: {},
          cookies: {},
          isBehindTrustedProxy: true,
          remoteAddress:
            getMajorNodeVersion() === 16 ? "::ffff:127.0.0.1" : "::1",
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it parses query parameters", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3317, () => {
      fetch({
        url: new URL("http://localhost:3317?foo=bar&baz=qux"),
        method: "GET",
        headers: {},
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.query, { foo: "bar", baz: "qux" });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it discovers routes", async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3340, () => {
      fetch({
        url: new URL("http://localhost:3340/foo/bar"),
        method: "GET",
        headers: {},
        timeoutInMS: 500,
      }).then(({ body }) => {
        t.same(
          agent
            .getRoutes()
            .asArray()
            .find((route) => route.path === "/foo/bar"),
          {
            path: "/foo/bar",
            method: "GET",
            hits: 1,
            rateLimitedCount: 0,
            graphql: undefined,
            apispec: {},
            graphQLSchema: undefined,
          }
        );
        server.close();
        resolve();
      });
    });
  });
});

t.test(
  "it does not discover route if server response is error code",
  async (t) => {
    const server = http.createServer((req, res) => {
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(3341, () => {
        fetch({
          url: new URL("http://localhost:3341/not-found"),
          method: "GET",
          headers: {},
          timeoutInMS: 500,
        }).then(() => {
          t.equal(
            agent
              .getRoutes()
              .asArray()
              .find((route) => route.path === "/not-found"),
            undefined
          );
          server.close();
          resolve();
        });
      });
    });
  }
);

t.test(
  "it only discovers redirects to other hosts or for non-GET methods",
  async (t) => {
    const server = http.createServer((req, res) => {
      const path = req.url ?? "";
      if (path === "/redirect-relative") {
        res.writeHead(302, { Location: "/login-page" });
      } else if (path === "/redirect-set-header") {
        res.statusCode = 302;
        res.setHeader("Location", "/login-page");
      } else if (path === "/redirect-absolute") {
        res.writeHead(301, { Location: `http://${req.headers.host}/target` });
      } else if (path === "/redirect-external") {
        res.writeHead(302, { Location: "https://accounts.example.com/auth" });
      } else if (path === "/redirect-post") {
        res.writeHead(302, { Location: "/dashboard" });
      } else {
        res.statusCode = 404;
      }
      res.end();
    });

    const discovered = (path: string, method = "GET") =>
      agent
        .getRoutes()
        .asArray()
        .some((route) => route.path === path && route.method === method);

    await new Promise<void>((resolve) => {
      server.listen(3342, async () => {
        const request = (path: string, method = "GET") =>
          fetch({
            url: new URL(`http://localhost:3342${path}`),
            method,
            headers: {},
            timeoutInMS: 500,
          });

        t.equal((await request("/redirect-relative")).statusCode, 302);
        t.equal((await request("/redirect-set-header")).statusCode, 302);
        t.equal((await request("/redirect-absolute")).statusCode, 301);
        t.equal((await request("/redirect-external")).statusCode, 302);
        t.equal((await request("/redirect-post", "POST")).statusCode, 302);

        t.equal(discovered("/redirect-relative"), false);
        t.equal(discovered("/redirect-set-header"), false);
        t.equal(discovered("/redirect-absolute"), false);
        t.equal(discovered("/redirect-external"), true);
        t.equal(discovered("/redirect-post", "POST"), true);

        server.close();
        resolve();
      });
    });
  }
);

t.test("it parses cookies", async (t) => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3318, () => {
      fetch({
        url: new URL("http://localhost:3318"),
        method: "GET",
        headers: {
          Cookie: "foo=bar; baz=qux",
        },
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.cookies, { foo: "bar", baz: "qux" });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it parses x-forwarded-for header with proxy", async (t) => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3316, () => {
      fetch({
        url: new URL("http://localhost:3316"),
        method: "GET",
        headers: {
          "x-forwarded-for":
            "1.2.3.4,2001:db8:85a3:8d3:1319:8a2e:370:7348,198.51.100.178",
        },
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.remoteAddress, "1.2.3.4");
        server.close();
        resolve();
      });
    });
  });
});

t.test("it uses x-forwarded-for header", async (t) => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3350, () => {
      fetch({
        url: new URL("http://localhost:3350"),
        method: "GET",
        headers: {
          "x-forwarded-for": "1.2.3.4,",
        },
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.remoteAddress, "1.2.3.4");
        server.close();
        resolve();
      });
    });
  });
});

t.test("it sets body in context", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3319, () => {
      fetch({
        url: new URL("http://localhost:3319"),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ foo: "bar" }),
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.body, { foo: "bar" });
        server.close();
        resolve();
      });
    });
  });
});

t.test(
  "it replays the body through Readable.toWeb()",
  {
    skip:
      getMajorNodeVersion() <= 16
        ? "Readable.toWeb() is not available on Node.js 16"
        : false,
  },
  async (t) => {
    process.env.NEXT_DEPLOYMENT_ID = "1";

    const server = http.createServer(async (req, res) => {
      try {
        // Hono's Node adapter uses Readable.toWeb() when exposing the raw Fetch body.
        // https://github.com/honojs/node-server/blob/v2.1.11/src/request.ts#L250-L252
        res.end(await text(Readable.toWeb(req)));
      } catch {
        res.statusCode = 500;
        res.end();
      }
    });
    t.teardown(() => {
      server.close();
    });

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const { port } = server.address() as AddressInfo;
    const payload = '{ "foo": "bar" }';
    const response = await fetch({
      url: new URL(`http://127.0.0.1:${port}`),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      timeoutInMS: 1000,
    });

    t.equal(response.statusCode, 200);
    t.equal(response.body, payload);
  }
);

function generateJsonPayload(sizeInMb: number) {
  const doubleQuotes = 2;
  const sizeInBytes = sizeInMb * 1024 * 1024 - doubleQuotes;

  return JSON.stringify("a".repeat(sizeInBytes));
}

// Send request using curl
// Returns the response message + status code in stdout
// We need this because http.request throws EPIPE write error when the server closes the connection abruptly
// We cannot read the status code or the response message when that happens
async function sendUsingCurl({
  url,
  method,
  headers,
  body,
  timeoutInMS,
}: {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string;
  timeoutInMS: number;
}) {
  const headersString = Object.entries(headers)
    .map(([key, value]) => `-H "${key}: ${value}"`)
    .join(" ");

  const tmpDir = await mkdtemp("/tmp/aikido-");
  const tmpFile = join(tmpDir, "/body.json");
  await writeFile(tmpFile, body, { encoding: "utf-8" });

  const { stdout } = await execAsync(
    `curl -X ${method} ${headersString} -d @${tmpFile} ${url} --max-time ${timeoutInMS / 1000} --write-out "%{http_code}"`
  );
  await unlink(tmpFile);

  return stdout;
}

t.test("it sends 413 when body is larger than 20 Mb", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    t.fail();
    res.end();
  });

  await new Promise<void>((resolve) => {
    server.listen(3320, () => {
      sendUsingCurl({
        url: new URL("http://localhost:3320"),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: generateJsonPayload(21),
        timeoutInMS: 2000,
      })
        .then((stdout) => {
          t.equal(
            stdout,
            "This request was aborted by Aikido firewall because the body size exceeded the maximum allowed size. Use AIKIDO_MAX_BODY_SIZE_MB to increase the limit.413"
          );
        })
        .catch((error) => {
          t.fail(error);
        })
        .finally(() => {
          server.close();
          resolve();
        });
    });
  });
});

t.test("body that is not JSON is ignored", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3321, () => {
      fetch({
        url: new URL("http://localhost:3321"),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: "not json",
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.body, undefined);
        server.close();
        resolve();
      });
    });
  });
});

t.test("it uses limit from AIKIDO_MAX_BODY_SIZE_MB", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.end();
  });

  await new Promise<void>((resolve) => {
    server.listen(3322, () => {
      process.env.AIKIDO_MAX_BODY_SIZE_MB = "1";
      Promise.all([
        sendUsingCurl({
          url: new URL("http://localhost:3322"),
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: generateJsonPayload(1),
          timeoutInMS: 2000,
        }),
        sendUsingCurl({
          url: new URL("http://localhost:3322"),
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: generateJsonPayload(2),
          timeoutInMS: 2000,
        }),
      ])
        .then(([response1, response2]) => {
          t.equal(response1, "200");
          t.same(
            response2,
            "This request was aborted by Aikido firewall because the body size exceeded the maximum allowed size. Use AIKIDO_MAX_BODY_SIZE_MB to increase the limit.413"
          );
        })
        .catch((error) => {
          t.fail(error);
        })
        .finally(() => {
          server.close();
          resolve();
        });
    });
  });
});

t.test("it wraps on request event of http", async () => {
  const server = http.createServer();
  server.on("request", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3367, () => {
      fetch({
        url: new URL("http://localhost:3367"),
        method: "GET",
        headers: {},
        timeoutInMS: 500,
        agent: new http.Agent({ keepAlive: false }),
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context, {
          url: "/",
          method: "GET",
          headers: { host: "localhost:3367", connection: "close" },
          query: {},
          route: "/",
          source: "http.createServer",
          routeParams: {},
          cookies: {},
          isBehindTrustedProxy: true,
          remoteAddress:
            getMajorNodeVersion() === 16 ? "::ffff:127.0.0.1" : "::1",
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it wraps on request event of https", async () => {
  // Otherwise, the self-signed certificate will be rejected
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

  const server = https.createServer({
    key: readFileSync(path.resolve(__dirname, "fixtures/key.pem")),
    cert: readFileSync(path.resolve(__dirname, "fixtures/cert.pem")),
  });

  server.on("request", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3361, () => {
      fetch({
        url: new URL("https://localhost:3361"),
        method: "GET",
        headers: {},
        timeoutInMS: 500,
        agent: new https.Agent({ keepAlive: false }),
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context, {
          url: "/",
          method: "GET",
          headers: { host: "localhost:3361", connection: "close" },
          query: {},
          route: "/",
          source: "https.createServer",
          routeParams: {},
          cookies: {},
          remoteAddress:
            getMajorNodeVersion() === 16 ? "::ffff:127.0.0.1" : "::1",
          isBehindTrustedProxy: true,
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("it checks if IP can access route", async (t) => {
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  process.env.NODE_ENV = "production";

  await new Promise<void>((resolve) => {
    server.listen(3324, () => {
      Promise.all([
        fetch({
          url: new URL("http://localhost:3324/ip-allowed"),
          method: "GET",
          headers: {
            "x-forwarded-for": "8.8.8.8",
          },
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3324/ip-allowed"),
          method: "GET",
          headers: {},
          timeoutInMS: 500,
        }),
        fetch({
          url: new URL("http://localhost:3324/ip-allowed"),
          method: "GET",
          headers: {
            "x-forwarded-for": "1.2.3.4",
          },
          timeoutInMS: 500,
        }),
      ]).then(([response1, response2, response3]) => {
        t.equal(response1.statusCode, 200);
        t.equal(response2.statusCode, 200);
        t.equal(response3.statusCode, 403);
        t.same(
          response3.body,
          "Your IP address is not allowed to access this resource. (Your IP: 1.2.3.4)"
        );
        server.close();
        resolve();
      });
    });
  });
});

t.test("it blocks IP address", async (t) => {
  await agent
    .getConfig()
    .updateFirewallLists(await mockedFetchListAPI.getLists(new Token("123")));
  const requestBlocked = channel("aikido.zen.request.blocked");
  const events: unknown[] = [];
  const onBlocked = (event: unknown) => events.push(event);
  requestBlocked.subscribe(onBlocked);
  t.teardown(() => {
    requestBlocked.unsubscribe(onBlocked);
  });

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain");
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3325, () => {
      Promise.all([
        fetch({
          url: new URL("http://localhost:3325"),
          method: "GET",
          headers: {
            "x-forwarded-for": "9.9.9.9",
          },
          timeoutInMS: 500,
          agent: new http.Agent({ keepAlive: false }),
        }),
        fetch({
          url: new URL("http://localhost:3325"),
          method: "GET",
          headers: { "x-forwarded-for": "5.6.7.89" },
          timeoutInMS: 500,
        }),
      ]).then(async ([response1, response2]) => {
        t.equal(response1.statusCode, 403);
        t.equal(
          response1.body,
          "Your IP address is blocked due to geo restrictions. (Your IP: 9.9.9.9)"
        );
        t.equal(response2.statusCode, 200);
        t.equal(
          agent.getInspectionStatistics().getStats().ipAddresses.breakdown[
            "monitored_list"
          ],
          1
        );
        for (const ip of ["5.6.7.90", "5.6.7.91"]) {
          const response = await fetch({
            url: new URL("http://localhost:3325"),
            method: "GET",
            headers: { "x-forwarded-for": ip },
            timeoutInMS: 500,
          });
          t.equal(response.statusCode, 403);
        }
        t.same(events, [
          {
            reason: "ip_list",
            mode: "block",
            ip: "9.9.9.9",
            list: { type: "geoip", id: "BE", name: "Belgium" },
          },
          {
            reason: "ip_list",
            mode: "block",
            ip: "5.6.7.90",
            list: { type: "tor", id: "exit_nodes" },
          },
          {
            reason: "ip_list",
            mode: "block",
            ip: "5.6.7.91",
            list: {
              type: "asn",
              id: "64500",
              name: "Example Networks; Europe",
            },
          },
        ]);

        const lists = await mockedFetchListAPI.getLists(new Token("123"));
        t.teardown(() => agent.getConfig().updateFirewallLists(lists));
        await agent.getConfig().updateFirewallLists({
          ...lists,
          allowedIPAddresses: [
            {
              key: "custom/office",
              source: "custom",
              description: "office IPs",
              ips: ["5.6.7.89"],
            },
          ],
        });
        events.length = 0;
        for (const [ip, route, statusCode] of [
          ["5.6.7.89", "/", 200],
          ["127.0.0.1", "/", 200],
          ["5.6.7.89", "/ip-allowed", 403],
          ["5.6.7.92", "/", 403],
        ] as const) {
          const response = await fetch({
            url: new URL(`http://localhost:3325${route}`),
            method: "GET",
            headers: { "x-forwarded-for": ip },
            timeoutInMS: 500,
          });
          t.equal(response.statusCode, statusCode);
        }
        t.same(events, [{ reason: "ip_list", mode: "allow", ip: "5.6.7.92" }]);
        server.close();
        resolve();
      });
    });
  });
});

t.test(
  "it blocks IP address when there are multiple request handlers on server",
  async (t) => {
    const server = http.createServer((req, res) => {
      res.setHeader("Content-Type", "text/plain");
      res.end("OK");
    });

    server.on("request", (req, res) => {
      if (res.headersSent) {
        return;
      }

      res.setHeader("Content-Type", "text/plain");
      res.end("OK");
    });

    await new Promise<void>((resolve) => {
      server.listen(3326, () => {
        fetch({
          url: new URL("http://localhost:3326"),
          method: "GET",
          headers: {
            "x-forwarded-for": "9.9.9.9",
          },
          timeoutInMS: 500,
        }).then(({ statusCode, body }) => {
          t.equal(statusCode, 403);
          t.equal(
            body,
            "Your IP address is blocked due to geo restrictions. (Your IP: 9.9.9.9)"
          );
          server.close();
          resolve();
        });
      });
    });
  }
);

/**
 * Explanation:
 * - Makes a request to the server with a path traversal attack inside the pathname
 * - The /../ is not removed from the path during the request because path normalization is not applied (by default many http libraries do this, e.g. if new URL(...) is used)
 * - The server gets the raw string path from the HTTP header that is not normalized and passes it to path.join
 */
t.test("it blocks path traversal in path", async (t) => {
  const server = http.createServer((req, res) => {
    try {
      // req.url contains only the path and query string, not the full URL
      // e.g. "/foo/bar?baz=qux"
      // req.url is not sanitized, it's a raw string, thats why /../ is not removed
      const path = req.url || "/";
      const file = readFileSync(join(__dirname, path));

      res.statusCode = 200;
      res.end(file);
    } catch (error) {
      res.statusCode = 500;
      if (error instanceof Error) {
        res.end(error.message);
        return;
      }
      res.end("Internal server error");
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(3327, async () => {
      const response = await new Promise((resolve, reject) => {
        // Directly using http.request with a url-like object to prevent path normalization that would remove /../
        const req = http.request(
          {
            hostname: "localhost",
            port: 3327,
            path: "/../package.json", // Path traversal attempt
            method: "GET",
          },
          (res) => {
            let data = "";

            res.on("data", (chunk) => {
              data += chunk;
            });

            res.on("end", () => {
              resolve(data);
            });
          }
        );

        req.on("error", (err) => {
          reject(err);
        });

        req.end();
      });

      t.equal(
        response,
        "Zen has blocked a path traversal attack: path.normalize(...) originating from url."
      );
      server.close();
      resolve();
    });
  });
});

t.test("it blocks double encoded path traversal", async (t) => {
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url!, `http://${req.headers.host}`);
      const filePath = url.searchParams.get("path");
      const fileUrl = new URL(`file:///public/${filePath}`);
      const file = readFileSync(fileUrl);

      res.statusCode = 200;
      res.end(file);
    } catch (error) {
      res.statusCode = 500;
      if (error instanceof Error) {
        res.end(error.message);
        return;
      }
      res.end("Internal server error");
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(3397, async () => {
      fetch({
        url: new URL("http://localhost:3397/?path=.%252E/etc/passwd"),
        method: "GET",
        headers: {
          "x-forwarded-for": "1.2.3.4",
        },
        timeoutInMS: 500,
      }).then(({ statusCode, body }) => {
        t.equal(statusCode, 500);
        t.equal(
          body,
          "Zen has blocked a path traversal attack: fs.readFileSync(...) originating from query.path"
        );
        server.close();
        resolve();
      });
    });
  });
});

t.test(
  "attackers should not be able to discover routes through rate limiting",
  async (t) => {
    const server = http.createServer((req, res) => {
      const result = shouldBlockRequest();
      if (result.block) {
        if (result.type === "ratelimited") {
          res.statusCode = 429;
          res.end("You are rate limited by Zen.");
          return;
        }
        if (result.type === "blocked") {
          res.statusCode = 403;
          res.end("You are blocked by Zen.");
          return;
        }
      }
      res.statusCode = 200;
      res.end("OK");
    });

    await new Promise<void>((resolve) => {
      server.listen(3328, async () => {
        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3328/routes/abc.js"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          200
        );

        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3328/routes/abc.js"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          200
        );

        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3328/routes/abc.js"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          429
        );

        // static files like "abc.js" should NOT be discovered
        // even if they are rate limited, because shouldDiscoverRoute() would reject them due to the .js extension
        const discoveredRoute = agent
          .getRoutes()
          .asArray()
          .find((route) => route.path === "/routes/abc.js");

        t.equal(
          discoveredRoute,
          undefined,
          "Static files should not be discovered even when rate limited"
        );

        server.close();
        resolve();
      });
    });
  }
);

t.test("rate limiting works with url encoded paths", async (t) => {
  const server = http.createServer((req, res) => {
    const result = shouldBlockRequest();
    if (result.block) {
      if (result.type === "ratelimited") {
        res.statusCode = 429;
        res.end("You are rate limited by Zen.");
        return;
      }
      if (result.type === "blocked") {
        res.statusCode = 403;
        res.end("You are blocked by Zen.");
        return;
      }
    }
    res.statusCode = 200;
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3329, async () => {
      t.equal(
        (
          await fetch({
            url: new URL("http://localhost:3329/rate-limited"),
            method: "GET",
            headers: {},
            timeoutInMS: 500,
          })
        ).statusCode,
        200
      );

      t.equal(
        (
          await fetch({
            url: new URL("http://localhost:3329/rate-limited"),
            method: "GET",
            headers: {},
            timeoutInMS: 500,
          })
        ).statusCode,
        200
      );

      t.equal(
        (
          await fetch({
            url: new URL("http://localhost:3329/rate-limited"),
            method: "GET",
            headers: {},
            timeoutInMS: 500,
          })
        ).statusCode,
        429
      );

      t.equal(
        (
          await fetch({
            url: new URL("http://localhost:3329/%72ate-limited"),
            method: "GET",
            headers: {},
            timeoutInMS: 500,
          })
        ).statusCode,
        429
      );

      server.close();
      resolve();
    });
  });
});

t.test("it reports attack waves", async (t) => {
  const server = http.createServer((req, res) => {
    res.statusCode = 404;
    res.end("OK");
  });

  api.clear();

  await new Promise<void>((resolve) => {
    server.listen(3229, async () => {
      for (let i = 0; i < 3; i++) {
        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3229/.env"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          404
        );

        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3229/wp-config.php"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          404
        );

        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3229/../test"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          404
        );

        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3229/etc/passwd"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          404
        );
        t.equal(
          (
            await fetch({
              url: new URL("http://localhost:3229/.git/config"),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          404
        );

        t.equal(
          (
            await fetch({
              url: new URL(
                "http://localhost:3229/%systemroot%/system32/cmd.exe"
              ),
              method: "GET",
              headers: {},
              timeoutInMS: 500,
            })
          ).statusCode,
          404
        );
      }

      t.match(api.getEvents(), [
        {
          type: "detected_attack_wave",
          attack: {
            metadata: {},
            user: undefined,
          },
          request: {
            ipAddress:
              getMajorNodeVersion() === 16 ? "::ffff:127.0.0.1" : "::1",
            source: "http.createServer",
          },
          agent: {
            library: "firewall-node",
          },
        },
      ]);

      await agent.flushStats(1000);

      t.match(api.getEvents(), [
        {
          type: "detected_attack_wave",
          attack: {
            metadata: {
              samples: JSON.stringify([
                {
                  method: "GET",
                  url: "/../package.json",
                },
                {
                  method: "GET",
                  url: "/.env",
                },
                {
                  method: "GET",
                  url: "/wp-config.php",
                },
                {
                  method: "GET",
                  url: "/etc/passwd",
                },
                {
                  method: "GET",
                  url: "/.git/config",
                },
                {
                  method: "GET",
                  url: "/%systemroot%/system32/cmd.exe",
                },
              ]),
            },
            user: undefined,
          },
          request: {
            ipAddress:
              getMajorNodeVersion() === 16 ? "::ffff:127.0.0.1" : "::1",
            source: "http.createServer",
          },
          agent: {
            library: "firewall-node",
          },
        },
        {
          type: "heartbeat",
          stats: {
            requests: {
              attackWaves: {
                total: 1,
                blocked: 0,
              },
            },
          },
        },
      ]);

      server.close();
      resolve();
    });
  });
});

t.test("It decodes multipart form data and sets body in context", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3230, () => {
      fetch({
        url: new URL("http://localhost:3230"),
        method: "POST",
        headers: {
          "Content-Type":
            "multipart/form-data; boundary=----WebKitFormBoundary7MA4YWxkTrZu0gW",
        },
        body: '------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="field1"\r\n\r\nvalue1\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="field2"\r\n\r\n{"abc": "test", "arr": ["c"]}\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW--',
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.body, {
          fields: [
            { name: "field1", value: "value1" },
            { name: "field2", value: { abc: "test", arr: ["c"] } },
          ],
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("It ignores multipart form data files", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3231, () => {
      fetch({
        url: new URL("http://localhost:3231"),
        method: "POST",
        headers: {
          "Content-Type":
            "multipart/form-data; boundary=----WebKitFormBoundary7MA4YWxkTrZu0gW",
        },
        body: '------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="field1"\r\n\r\nvalueabc\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="file1"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nThis is the content of the file.\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="field2"\r\n\r\n{"abc": "test", "arr": ["c"]}\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW--',
        timeoutInMS: 500,
      }).then(({ body }) => {
        const context = JSON.parse(body);
        t.same(context.body, {
          fields: [
            { name: "field1", value: "valueabc" },
            { name: "field2", value: { abc: "test", arr: ["c"] } },
          ],
        });
        server.close();
        resolve();
      });
    });
  });
});

t.test("rate limits requests when NEXT_DEPLOYMENT_ID is set", async (t) => {
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.statusCode = 200;
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3233, async () => {
      const req = () =>
        fetch({
          url: new URL("http://localhost:3233/rate-limited"),
          method: "GET",
          headers: { "x-forwarded-for": "100.0.0.1" },
          timeoutInMS: 500,
        });

      t.equal((await req()).statusCode, 200);
      t.equal((await req()).statusCode, 200);

      const blocked = await req();
      t.equal(blocked.statusCode, 429);
      t.match(blocked.body, /You are rate limited by Zen/);

      server.close();
      resolve();
    });
  });
});

t.test("does not rate limit when NEXT_DEPLOYMENT_ID is not set", async (t) => {
  const server = http.createServer((req, res) => {
    res.statusCode = 200;
    res.end("OK");
  });

  await new Promise<void>((resolve) => {
    server.listen(3234, async () => {
      const req = () =>
        fetch({
          url: new URL("http://localhost:3234/rate-limited"),
          method: "GET",
          headers: { "x-forwarded-for": "100.0.0.2" },
          timeoutInMS: 500,
        });

      t.equal((await req()).statusCode, 200);
      t.equal((await req()).statusCode, 200);
      t.equal((await req()).statusCode, 200);

      server.close();
      resolve();
    });
  });
});

t.test("Invalid multipart form data is ignored", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  await new Promise<void>((resolve) => {
    server.listen(3232, () => {
      fetch({
        url: new URL("http://localhost:3232"),
        method: "POST",
        headers: {
          "Content-Type":
            "multipart/form-data; boundary=----WebKitFormBoundaryABCDEFGHIJ",
        },
        body: '------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="field1"\r\n\r\nvalueabc\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW\r\nContent-Disposition: form-data; name="field2"\r\n\r\n{"abc": "test", "arr": ["c"]}\r\n------WebKitFormBoundary7MA4YWxkTrZu0gW--',
        timeoutInMS: 500,
      }).then(({ statusCode, body }) => {
        t.same(statusCode, 200);
        const context = JSON.parse(body);
        t.same(context.body, undefined);
        server.close();
        resolve();
      });
    });
  });
});

t.test("It limits the number of parsed urlencoded fields", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  const body = Array.from({ length: 5000 }, (_, i) => `a${i}=b`).join("&");

  await new Promise<void>((resolve) => {
    server.listen(3236, () => {
      fetch({
        url: new URL("http://localhost:3236"),
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        timeoutInMS: 2000,
      }).then(({ statusCode, body }) => {
        t.same(statusCode, 200);
        const context = JSON.parse(body);
        t.same(context.body.fields.length, 1000);
        server.close();
        resolve();
      });
    });
  });
});

t.test("It limits the number of parsed multipart parts", async (t) => {
  // Enables body parsing
  process.env.NEXT_DEPLOYMENT_ID = "1";

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(getContext()));
  });

  const boundary = "----TestBoundary";
  const body =
    Array.from(
      { length: 5000 },
      (_, i) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="a${i}"\r\n\r\nb\r\n`
    ).join("") + `--${boundary}--`;

  await new Promise<void>((resolve) => {
    server.listen(3237, () => {
      fetch({
        url: new URL("http://localhost:3237"),
        method: "POST",
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
        },
        body,
        timeoutInMS: 2000,
      }).then(({ statusCode, body }) => {
        t.same(statusCode, 200);
        const context = JSON.parse(body);
        t.same(context.body.fields.length, 1000);
        server.close();
        resolve();
      });
    });
  });
});

t.test(
  "Multipart form data without boundary does not crash the process",
  async (t) => {
    // Enables body parsing
    process.env.NEXT_DEPLOYMENT_ID = "1";

    const server = http.createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(getContext()));
    });

    await new Promise<void>((resolve) => {
      server.listen(3235, () => {
        fetch({
          url: new URL("http://localhost:3235"),
          method: "POST",
          headers: {
            "Content-Type": "multipart/form-data",
          },
          body: "test",
          timeoutInMS: 500,
        }).then(({ statusCode, body }) => {
          t.same(statusCode, 200);
          const context = JSON.parse(body);
          t.same(context.body, undefined);
          server.close();
          resolve();
        });
      });
    });
  }
);

t.test(
  "it does not block a request whose path matches the exact absolute file being served",
  async (t) => {
    const tmpDir = await mkdtemp("/tmp/aikido-");
    const tmpFile = join(tmpDir, "generated-style-test.css");
    await writeFile(tmpFile, "body { color: red; }", { encoding: "utf-8" });

    const server = http.createServer((req, res) => {
      try {
        const file = readFileSync(req.url || "");

        res.statusCode = 200;
        res.end(file);
      } catch (error) {
        res.statusCode = 500;
        if (error instanceof Error) {
          res.end(error.message);
          return;
        }
        res.end("Internal server error");
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(3398, async () => {
        const response = await new Promise<{
          statusCode: number | undefined;
          body: string;
        }>((resolve, reject) => {
          const req = http.request(
            {
              hostname: "localhost",
              port: 3398,
              path: tmpFile,
              method: "GET",
            },
            (res) => {
              let data = "";

              res.on("data", (chunk) => {
                data += chunk;
              });

              res.on("end", () => {
                resolve({ statusCode: res.statusCode, body: data });
              });
            }
          );

          req.on("error", (err) => {
            reject(err);
          });

          req.end();
        });

        t.equal(response.statusCode, 200);
        t.equal(response.body, "body { color: red; }");

        server.close();
        await unlink(tmpFile);
        resolve();
      });
    });
  }
);

t.test(
  "it blocks path traversal once when source maps are enabled",
  // ESM frames are file:// URLs, so Node does not call path.resolve for them
  { skip: isEsmUnitTest() ? "requires CommonJS" : false },
  async (t) => {
    api.clear();

    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url!, `http://${req.headers.host}`);
        res.end(readFileSync(url.searchParams.get("name")!));
      } catch (error) {
        res.statusCode = 500;
        res.end(error instanceof Error ? error.message : "Internal error");
      }
    });

    process.setSourceMapsEnabled(true);
    try {
      await new Promise<void>((resolve) => {
        // The payload is a CommonJS file that is part of the stack trace
        const name = encodeURIComponent(__filename);
        server.listen(3398, () => {
          fetch({
            url: new URL(`http://localhost:3398/?name=${name}`),
            method: "GET",
            headers: { "x-forwarded-for": "1.2.3.4" },
            timeoutInMS: 500,
          }).then(({ statusCode, body }) => {
            t.equal(statusCode, 500);
            t.equal(
              body,
              "Zen has blocked a path traversal attack: fs.readFileSync(...) originating from query.name"
            );
            server.close();
            resolve();
          });
        });
      });
    } finally {
      process.setSourceMapsEnabled(false);
    }

    await sleep(100);

    const attacks = api
      .getEvents()
      .filter((event) => event.type === "detected_attack");
    t.equal(attacks.length, 1);
    t.match(attacks[0], {
      attack: { kind: "path_traversal", operation: "fs.readFileSync" },
    });
  }
);
