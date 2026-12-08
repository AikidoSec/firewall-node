import * as t from "tap";
import type { Test } from "tap";
import type { Context } from "../Context";
import { buildErrorSignal, buildErrorSignalMetadata } from "./buildErrorSignal";

const context: Context = {
  url: "http://localhost/api/orders/1?token=secret",
  method: "POST",
  query: { token: "secret" },
  headers: { "user-agent": "agent", cookie: "a=b" },
  routeParams: {},
  remoteAddress: "1.2.3.4",
  body: { password: "secret" },
  cookies: { a: "b" },
  source: "express",
  route: "/api/orders/:id",
};

t.test("it builds metadata from an error", async (t) => {
  const error = new TypeError("Cannot read properties of undefined");
  const metadata = buildErrorSignalMetadata(error);

  t.same(metadata.errorType, "TypeError");
  t.same(metadata.message, "Cannot read properties of undefined");
  t.match(metadata.stackTrace, /^TypeError: Cannot read properties/);
});

t.test("it truncates long fields", async (t) => {
  const error = new Error("m".repeat(5000));
  error.name = "N".repeat(1000);
  error.stack = "s".repeat(20000);
  const metadata = buildErrorSignalMetadata(error);

  t.same(metadata.errorType?.length, 256);
  t.same(metadata.message?.length, 1024);
  t.same(metadata.stackTrace?.length, 8192);
});

t.test("it keeps the top of the stack trace", async (t) => {
  const error = new Error("test");
  error.stack = `Error: test\n    at top (file.js:1:1)\n${"    at other (file.js:2:2)\n".repeat(1000)}`;
  const metadata = buildErrorSignalMetadata(error);

  t.ok(
    metadata.stackTrace?.startsWith("Error: test\n    at top (file.js:1:1)")
  );
});

t.test("it omits empty and missing fields", async (t) => {
  const error = new Error("");
  error.name = "";
  error.stack = undefined;

  t.same(buildErrorSignalMetadata(error), {});
  t.same(buildErrorSignalMetadata(undefined), {});
  t.same(buildErrorSignalMetadata(null), {});
  t.same(buildErrorSignalMetadata(42), {});
  t.same(buildErrorSignalMetadata(""), {});
});

t.test("it handles thrown strings", async (t) => {
  t.same(buildErrorSignalMetadata("boom"), { message: "boom" });
});

t.test("it does not throw if a getter throws", async (t) => {
  const error = {
    get message(): string {
      throw new Error("nope");
    },
    name: "Custom",
  };

  t.same(buildErrorSignalMetadata(error), { errorType: "Custom" });
});

t.test("it builds a signal with only the shared request fields", async (t) => {
  const error = new Error("test");
  const signal = buildErrorSignal(error, { ...context, user: { id: "1" } });

  t.ok(signal);
  t.same(signal?.type, "error");
  t.ok(typeof signal?.time === "number");
  t.same(signal?.request, {
    ipAddress: "1.2.3.4",
    method: "POST",
    userAgent: "agent",
    source: "express",
    route: "/api/orders/:id",
  });
  t.same(signal?.user, { id: "1" });
  t.same(Object.keys(signal?.metadata ?? {}).sort(), [
    "errorType",
    "message",
    "stackTrace",
  ]);
});

t.test("it omits optional request fields", async (t) => {
  const signal = buildErrorSignal(new Error("test"), {
    ...context,
    method: undefined,
    route: undefined,
    headers: {},
  });

  t.same(signal?.request, { ipAddress: "1.2.3.4", source: "express" });
  t.notOk(signal && "user" in signal);
});

t.test("it returns undefined without an IP address", async (t) => {
  t.same(
    buildErrorSignal(new Error("test"), {
      ...context,
      remoteAddress: undefined,
    }),
    undefined
  );
});

function pollute(t: Test, keys: string[]) {
  for (const key of keys) {
    // @ts-expect-error
    Object.prototype[key] = "polluted";
  }
  t.teardown(() => {
    for (const key of keys) {
      // @ts-expect-error
      delete Object.prototype[key];
    }
  });
}

t.test(
  "metadata does not inherit from a polluted Object.prototype",
  async (t) => {
    pollute(t, ["errorType", "message", "stackTrace", "name", "stack"]);

    const metadata = buildErrorSignalMetadata({});
    t.same(metadata.errorType, undefined);
    t.same(metadata.message, undefined);
    t.same(metadata.stackTrace, undefined);
    t.same(Object.getPrototypeOf(metadata), null);

    const emptyError = new Error("");
    emptyError.stack = undefined;
    const fromError = buildErrorSignalMetadata(emptyError);
    t.same(fromError.message, undefined);
    t.same(fromError.stackTrace, undefined);
  }
);

t.test(
  "signal does not inherit from a polluted Object.prototype",
  async (t) => {
    pollute(t, ["method", "userAgent", "route", "user", "user-agent"]);

    const minimalContext = {
      remoteAddress: "1.2.3.4",
      source: "express",
      headers: {},
    } as unknown as Context;
    const signal = buildErrorSignal(new Error("test"), minimalContext);

    t.ok(signal);
    t.same(signal?.user, undefined);
    t.same(signal?.request.method, undefined);
    t.same(signal?.request.userAgent, undefined);
    t.same(signal?.request.route, undefined);
    t.same(Object.getPrototypeOf(signal), null);
    t.same(Object.getPrototypeOf(signal?.request), null);
    t.same(JSON.parse(JSON.stringify(signal)).request, {
      ipAddress: "1.2.3.4",
      source: "express",
    });
  }
);
