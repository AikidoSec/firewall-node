import * as dc from "diagnostics_channel";
import { lookup } from "dns";
import type { DiagnosticsChannel } from "undici-v7";
import { Agent } from "../agent/Agent";
import { getInstance } from "../agent/AgentSingleton";
import { getContext } from "../agent/Context";
import { Hooks } from "../agent/hooks/Hooks";
import { InterceptorResult } from "../agent/hooks/InterceptorResult";
import { Wrapper } from "../agent/Wrapper";
import { getSemverNodeVersion } from "../helpers/getNodeVersion";
import { cleanError } from "../helpers/cleanError";
import { escapeHTML } from "../helpers/escapeHTML";
import { isVersionGreaterOrEqual } from "../helpers/isVersionGreaterOrEqual";
import { wrap } from "../helpers/wrap";
import { checkContextForSSRF } from "../vulnerabilities/ssrf/checkContextForSSRF";
import { inspectDNSLookupCalls } from "../vulnerabilities/ssrf/inspectDNSLookupCalls";
import { wrapDispatch } from "./undici/wrapDispatch";
import { wrapExport } from "../agent/hooks/wrapExport";
import { getHostnameAndPortFromArgs } from "./undici/getHostnameAndPortFromArgs";
import type { PartialWrapPackageInfo } from "../agent/hooks/WrapPackageInfo";
import {
  type AIResponseParser,
  createAIResponseParser,
} from "../ai-governance/AIResponseParser";
import { isAIProviderTrafficCaptureEnabled } from "../ai-governance/isAIProviderTrafficCaptureEnabled";
import { recordAICall } from "../ai-governance/recordAICall";
import { parseHeaders } from "./undici/parseHeaders";
import { isAIRequestPath } from "../ai-governance/parseAIResponse";

const methods = [
  "request",
  "stream",
  "pipeline",
  "connect",
  "fetch",
  "upgrade",
] as const;

export class Undici implements Wrapper {
  private subscribedToResponses = false;
  private readonly aiResponseParsers = new WeakMap<object, AIResponseParser>();

  private subscribeToResponses() {
    if (!isAIProviderTrafficCaptureEnabled() || this.subscribedToResponses) {
      return;
    }

    this.subscribedToResponses = true;
    dc.subscribe("undici:request:headers", this.onAIResponseHeaders);
    dc.subscribe("undici:request:bodyChunkReceived", this.onAIResponseChunk);
    dc.subscribe("undici:request:trailers", this.onAIResponseEnd);
    dc.subscribe("undici:request:error", this.onAIResponseError);
  }

  private readonly onAIResponseHeaders = (message: unknown) => {
    try {
      const { request, response } =
        message as DiagnosticsChannel.RequestHeadersMessage;
      if (
        request.method !== "POST" ||
        response.statusCode < 200 ||
        response.statusCode >= 300 ||
        !isAIRequestPath(request.path.split(/[?#]/, 1)[0])
      ) {
        return;
      }

      const url = new URL(request.path, request.origin);
      const headers = parseHeaders(response.headers);
      let contentType: string | undefined;
      if (typeof headers["content-type"] === "string") {
        contentType = headers["content-type"];
      }
      let contentEncoding: string | undefined;
      if (typeof headers["content-encoding"] === "string") {
        contentEncoding = headers["content-encoding"];
      }
      const parser = createAIResponseParser({
        url,
        contentType,
        contentEncoding,
        onCall: (call) => recordAICall(url, call),
      });
      if (parser) {
        this.aiResponseParsers.set(request, parser);
      }
    } catch {
      return;
    }
  };

  private readonly onAIResponseChunk = (message: unknown) => {
    try {
      const { request, chunk } =
        message as DiagnosticsChannel.RequestBodyChunkReceivedMessage;
      if (Buffer.isBuffer(chunk)) {
        this.aiResponseParsers.get(request)?.write(chunk);
      }
    } catch {
      return;
    }
  };

  private readonly onAIResponseEnd = (message: unknown) => {
    try {
      const { request } = message as DiagnosticsChannel.RequestTrailersMessage;
      this.aiResponseParsers.get(request)?.end();
      this.aiResponseParsers.delete(request);
    } catch {
      return;
    }
  };

  private readonly onAIResponseError = (message: unknown) => {
    try {
      const { request } = message as DiagnosticsChannel.RequestErrorMessage;
      this.aiResponseParsers.get(request)?.destroy();
      this.aiResponseParsers.delete(request);
    } catch {
      return;
    }
  };

  private getBlockedHostname(
    args: unknown[],
    agent: Agent
  ): string | undefined {
    try {
      const hostnameAndPort = getHostnameAndPortFromArgs(args);
      if (!hostnameAndPort) {
        return undefined;
      }

      const { hostname, port } = hostnameAndPort;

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
    port: number | undefined,
    method: string
  ): InterceptorResult {
    const context = getContext();

    if (!context) {
      return undefined;
    }

    return checkContextForSSRF({
      hostname: hostname,
      operation: `undici.${method}`,
      context,
      port,
    });
  }

  private inspect(args: unknown[], method: string): InterceptorResult {
    const hostnameAndPort = getHostnameAndPortFromArgs(args);
    if (hostnameAndPort) {
      const attack = this.inspectHostname(
        hostnameAndPort.hostname,
        hostnameAndPort.port,
        method
      );
      if (attack) {
        return attack;
      }
    }

    return undefined;
  }

  private patchGlobalDispatcher(
    agent: Agent,
    undiciModule: typeof import("undici-v8")
  ) {
    const dispatcher = new undiciModule.Agent({
      connect: {
        lookup: inspectDNSLookupCalls(
          lookup,
          agent,
          "undici",
          // We don't know the method here, so we just use "undici.[method]"
          "undici.[method]"
        ),
      },
    });

    dispatcher.dispatch = wrapDispatch(dispatcher.dispatch, agent);

    // We'll set a global dispatcher that will inspect the resolved IP address (and thus preventing TOCTOU attacks)
    undiciModule.setGlobalDispatcher(dispatcher);
  }

  private patchExports(
    exports: typeof import("undici-v8"),
    pkgInfo: PartialWrapPackageInfo
  ) {
    const agent = getInstance();

    if (!agent) {
      // No agent, we can't do anything
      return;
    }

    // Immediately patch the global dispatcher before returning the module
    // The global dispatcher might be overwritten by the user
    // But at least they have a reference to our dispatcher instead of the original one
    // (In case the user has a custom dispatcher that conditionally calls the original dispatcher)
    this.patchGlobalDispatcher(agent, exports);

    // Print a warning that we can't provide protection if setGlobalDispatcher is called
    wrapExport(exports, "setGlobalDispatcher", pkgInfo, {
      kind: undefined,
      inspectArgs: (_, agent) => {
        agent.log(
          `undici.setGlobalDispatcher(..) was called, we can't guarantee protection!`
        );
      },
    });

    // Wrap all methods that can make requests
    for (const method of methods) {
      wrapExport(exports, method, pkgInfo, {
        kind: "outgoing_http_op",
        // Whenever a request is made, we'll check the hostname whether it's a private IP
        inspectArgs: (args) => {
          return this.inspect(args, method);
        },
      });

      if (typeof exports[method] !== "function") {
        continue;
      }

      // Not part of inspectArgs, outbound rules also apply when attack checks are skipped
      wrap(exports, method, (original) => {
        const getBlockedHostname = (args: unknown[]) =>
          this.getBlockedHostname(args, agent);

        return function wrapped() {
          const hostname = getBlockedHostname(Array.from(arguments));
          if (hostname) {
            throw cleanError(
              new Error(
                `Zen has blocked an outbound connection: undici.${method}(...) to ${escapeHTML(hostname)}`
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

  wrap(hooks: Hooks) {
    if (!isVersionGreaterOrEqual("16.8.0", getSemverNodeVersion())) {
      // Undici requires Node.js 16.8+ (due to web streams)
      return;
    }

    this.subscribeToResponses();

    hooks
      .addPackage("undici")
      .withVersion("^4.0.0 || ^5.0.0 || ^6.0.0 || ^7.0.0 || ^8.0.0")
      .onRequire((exports, pkgInfo) => this.patchExports(exports, pkgInfo))
      .addFileInstrumentation({
        path: "./index.js",
        functions: [],
        accessLocalVariables: {
          names: ["module.exports"],
          cb: (vars, pkgInfo) => this.patchExports(vars[0], pkgInfo),
        },
      });
  }
}
