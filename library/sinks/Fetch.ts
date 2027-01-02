import { lookup } from "dns";
import { Agent } from "../agent/Agent";
import { getInstance } from "../agent/AgentSingleton";
import { getContext } from "../agent/Context";
import { InterceptorResult } from "../agent/hooks/InterceptorResult";
import { wrapExport } from "../agent/hooks/wrapExport";
import { Wrapper } from "../agent/Wrapper";
import { cleanError } from "../helpers/cleanError";
import { escapeHTML } from "../helpers/escapeHTML";
import { getPortFromURL } from "../helpers/getPortFromURL";
import { normalizeHostname } from "../helpers/normalizeHostname";
import { tryParseURL } from "../helpers/tryParseURL";
import { wrap } from "../helpers/wrap";
import { checkContextForSSRF } from "../vulnerabilities/ssrf/checkContextForSSRF";
import { inspectDNSLookupCalls } from "../vulnerabilities/ssrf/inspectDNSLookupCalls";
import { wrapDispatch } from "./undici/wrapDispatch";
import { getInternalDispatcherOptions } from "./undici/getInternalDispatcherOptions";

// Marks a dispatcher instance we've already patched to prevent double-patching
const patchedDispatcherSymbol = Symbol.for("zen.dispatcher.patched");

export class Fetch implements Wrapper {
  private patchedGlobalDispatcher = false;

  private getBlockedHostname(
    args: unknown[],
    agent: Agent
  ): string | undefined {
    try {
      const input = args[0];
      let url: URL | undefined;
      if (typeof input === "string" || Array.isArray(input)) {
        url = tryParseURL(input.toString());
      } else if (input instanceof URL) {
        url = input;
      } else if (input instanceof Request) {
        url = tryParseURL(input.url);
      }

      if (!url || url.hostname.length === 0) {
        return undefined;
      }

      const hostname = normalizeHostname(url.hostname);
      const port = getPortFromURL(url);

      if (typeof port === "number" && port > 0) {
        agent.onConnectHostname(hostname, port);
      }

      return agent.getConfig().shouldBlockOutgoingRequest(hostname)
        ? hostname
        : undefined;
    } catch {
      return undefined;
    }
  }

  private inspectHostname(
    hostname: string,
    port: number | undefined
  ): InterceptorResult {
    hostname = normalizeHostname(hostname);

    const context = getContext();

    if (!context) {
      return undefined;
    }

    return checkContextForSSRF({
      hostname: hostname,
      operation: "fetch",
      context: context,
      port: port,
    });
  }

  inspectFetch(args: unknown[]): InterceptorResult {
    if (args.length > 0) {
      // URL string
      if (typeof args[0] === "string" && args[0].length > 0) {
        const url = tryParseURL(args[0]);
        if (url) {
          const attack = this.inspectHostname(
            url.hostname,
            getPortFromURL(url)
          );
          if (attack) {
            return attack;
          }
        }
      }

      // Fetch accepts any object with a stringifier. User input may be an array if the user provides an array
      // query parameter (e.g., ?example[0]=https://example.com/) in frameworks like Express. Since an Array has
      // a default stringifier, this is exploitable in a default setup.
      // The following condition ensures that we see the same value as what's passed down to the sink.
      if (Array.isArray(args[0])) {
        const url = tryParseURL(args[0].toString());
        if (url) {
          const attack = this.inspectHostname(
            url.hostname,
            getPortFromURL(url)
          );
          if (attack) {
            return attack;
          }
        }
      }

      // URL object
      if (args[0] instanceof URL && args[0].hostname.length > 0) {
        const attack = this.inspectHostname(
          args[0].hostname,
          getPortFromURL(args[0])
        );
        if (attack) {
          return attack;
        }
      }

      // Request object
      if (args[0] instanceof Request) {
        const url = tryParseURL(args[0].url);
        if (url) {
          const attack = this.inspectHostname(
            url.hostname,
            getPortFromURL(url)
          );
          if (attack) {
            return attack;
          }
        }
      }
    }

    return undefined;
  }

  // We'll set a global dispatcher that will allow us to inspect the resolved IPs (and thus preventing TOCTOU attacks)
  private patchGlobalDispatcher(agent: Agent) {
    const sym1 = Symbol.for("undici.globalDispatcher.1");
    // sym2 was introduced when undici v8 split the real Agent (sym2) from a legacy
    // Dispatcher1Wrapper shim (sym1). In undici v7 after PR #5368, both symbols point
    // to the same Agent with no wrapper.
    const sym2 = Symbol.for("undici.globalDispatcher.2");

    // @ts-expect-error Type is not defined
    const dispatcher1 = globalThis[sym1];
    // @ts-expect-error Type is not defined
    const dispatcher2 = globalThis[sym2];

    // The real undici Agent: prefer sym2 (Node.js v26+), fall back to sym1 (older).
    const realDispatcher = dispatcher2 || dispatcher1;

    if (!realDispatcher) {
      agent.log(
        `global dispatcher not found for fetch, we can't provide protection!`
      );
      return;
    }

    if (realDispatcher.constructor.name !== "Agent") {
      agent.log(
        `Expected Agent as global dispatcher for fetch but found ${realDispatcher.constructor.name}, we can't provide protection!`
      );
      return;
    }

    try {
      const lookupFn = inspectDNSLookupCalls(lookup, agent, "fetch", "fetch");

      // Create a new Agent with our custom DNS lookup interceptor.
      const newAgent = new realDispatcher.constructor({
        connect: { lookup: lookupFn },
      });
      newAgent.dispatch = wrapDispatch(newAgent.dispatch, agent);

      if (dispatcher2) {
        // @ts-expect-error Type is not defined
        globalThis[sym2] = newAgent;

        if (dispatcher1.constructor.name === "Dispatcher1Wrapper") {
          // undici v8 (Node.js v26+): sym1 holds a Dispatcher1Wrapper shim around the Agent.
          const newWrapper = new dispatcher1.constructor(newAgent);
          newWrapper.dispatch = wrapDispatch(newWrapper.dispatch, agent);
          // @ts-expect-error Type is not defined
          globalThis[sym1] = newWrapper;
        } else {
          // undici v7: PR #5368 (shipped in Node.js 24.17.0) changed setGlobalDispatcher to mirror
          // the Agent directly to sym1 instead of wrapping it in Dispatcher1Wrapper.
          // Creating a new agent would produce a broken dispatcher.

          // @ts-expect-error Type is not defined
          globalThis[sym1] = newAgent;
        }
      } else {
        // Older Node.js: only sym1 exists and it is already an Agent.
        // @ts-expect-error Type is not defined
        globalThis[sym1] = newAgent;
      }
    } catch {
      agent.log(
        `Failed to patch global dispatcher for fetch, we can't provide protection!`
      );
    }
  }

  private patchCustomDispatcher(dispatcher: unknown, agent: Agent) {
    if (!dispatcher || typeof dispatcher !== "object") {
      return;
    }

    const instance = dispatcher as Record<PropertyKey, unknown>;

    if (instance[patchedDispatcherSymbol]) {
      // Already patched this exact dispatcher instance
      return;
    }

    const originalDispatch = instance.dispatch;
    if (typeof originalDispatch !== "function") {
      return;
    }

    try {
      instance.dispatch = wrapDispatch(originalDispatch.bind(instance), agent);
      this.patchDispatcherConnectLookup(instance, agent);

      Object.defineProperty(instance, patchedDispatcherSymbol, {
        value: true,
        enumerable: false,
      });
    } catch {
      agent.log(
        `Failed to patch custom dispatcher for fetch, we can't guarantee protection!`
      );
    }
  }

  private patchDispatcherConnectLookup(
    instance: Record<PropertyKey, unknown>,
    agent: Agent
  ) {
    const options = getInternalDispatcherOptions(instance);

    if (!options) {
      agent.log(
        `Could not find internal options on custom dispatcher for fetch, we can only provide partial protection!`
      );
      return;
    }

    const canPatchConnect =
      options.connect === undefined ||
      (typeof options.connect === "object" && options.connect !== null);

    if (!canPatchConnect) {
      agent.log(
        `Custom dispatcher for fetch uses a function-based connect option, we can only provide partial protection!`
      );
      return;
    }

    const existingConnect = options.connect as { lookup?: unknown } | undefined;

    const existingLookup =
      typeof existingConnect?.lookup === "function"
        ? (existingConnect.lookup as typeof lookup)
        : lookup;

    const patchedLookupFn = inspectDNSLookupCalls(
      existingLookup,
      agent,
      "fetch",
      "fetch"
    );

    options.connect = {
      ...existingConnect,
      lookup: patchedLookupFn,
    };
  }

  wrap() {
    const agent = getInstance();

    if (!agent || typeof globalThis.fetch !== "function") {
      return;
    }

    // Fetch is lazy loaded in Node.js
    // By calling fetch() we ensure that the global dispatcher is available
    try {
      // @ts-expect-error Type is not defined
      globalThis.fetch().catch(() => {});
    } catch {
      // Ignore errors
    }

    // Not using hooks.addGlobal(...), it wraps later and skips functions that are already wrapped
    const pkgInfo = { name: "fetch", type: "global" } as const;
    wrapExport(globalThis, "fetch", pkgInfo, {
      kind: "outgoing_http_op",
      // Whenever a request is made, we'll check the hostname whether it's a private IP
      inspectArgs: (args) => this.inspectFetch(args),
      modifyArgs: (args, agent) => {
        if (!this.patchedGlobalDispatcher) {
          this.patchGlobalDispatcher(agent);
          this.patchedGlobalDispatcher = true;
        }

        if (
          args.length > 1 &&
          args[1] &&
          typeof args[1] === "object" &&
          !Array.isArray(args[1]) &&
          "dispatcher" in args[1]
        ) {
          this.patchCustomDispatcher(
            (args[1] as { dispatcher?: unknown }).dispatcher,
            agent
          );
        }

        return args;
      },
    });

    // Not part of inspectArgs, outbound rules also apply when attack checks are skipped
    wrap(globalThis, "fetch", (original) => {
      const getBlockedHostname = (args: unknown[]) =>
        this.getBlockedHostname(args, agent);

      return function wrapped() {
        const hostname = getBlockedHostname(Array.from(arguments));
        if (hostname) {
          throw cleanError(
            new Error(
              `Zen has blocked an outbound connection: fetch(...) to ${escapeHTML(hostname)}`
            )
          );
        }

        return original.apply(
          // @ts-expect-error We don't know the type of this
          this,
          arguments
        );
      };
    });
  }
}
