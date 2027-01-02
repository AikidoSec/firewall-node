import { lookup } from "dns";
import {
  type ClientRequest,
  type IncomingMessage,
  type RequestOptions,
} from "http";
import { Agent } from "../agent/Agent";
import { getInstance } from "../agent/AgentSingleton";
import { getContext } from "../agent/Context";
import { Hooks } from "../agent/hooks/Hooks";
import { InterceptorResult } from "../agent/hooks/InterceptorResult";
import { Wrapper } from "../agent/Wrapper";
import { cleanError } from "../helpers/cleanError";
import { escapeHTML } from "../helpers/escapeHTML";
import { getPortFromURL } from "../helpers/getPortFromURL";
import { wrap } from "../helpers/wrap";
import { checkContextForSSRF } from "../vulnerabilities/ssrf/checkContextForSSRF";
import { inspectDNSLookupCalls } from "../vulnerabilities/ssrf/inspectDNSLookupCalls";
import { isRedirectToPrivateIP } from "../vulnerabilities/ssrf/isRedirectToPrivateIP";
import { normalizeHostname } from "../helpers/normalizeHostname";
import {
  getRequestOptions,
  getUrlFromHTTPRequestArgs,
} from "./http-request/getUrlFromHTTPRequestArgs";
import { onHTTPResponse } from "./http-request/onHTTPResponse";
import { wrapExport } from "../agent/hooks/wrapExport";
import { isOptionsObject } from "./http-request/isOptionsObject";
import { checkContextForPathTraversal } from "../vulnerabilities/path-traversal/checkContextForPathTraversal";
import { createAIResponseParser } from "../ai-governance/AIResponseParser";
import { isAIRequestPath } from "../ai-governance/parseAIResponse";
import { isAIProviderTrafficCaptureEnabled } from "../ai-governance/isAIProviderTrafficCaptureEnabled";
import { recordAICall } from "../ai-governance/recordAICall";
import { tapResponseBody } from "./http-request/tapResponseBody";

export class HTTPRequest implements Wrapper {
  private readonly requestUrls = new WeakMap<object, URL>();

  private captureAIResponse(
    url: URL,
    request: ClientRequest,
    response: IncomingMessage
  ) {
    try {
      if (
        !isAIProviderTrafficCaptureEnabled() ||
        request.method !== "POST" ||
        !isAIRequestPath(url.pathname) ||
        !response.statusCode ||
        response.statusCode < 200 ||
        response.statusCode >= 300
      ) {
        return;
      }

      const parser = createAIResponseParser({
        url,
        contentType: response.headers["content-type"],
        contentEncoding: response.headers["content-encoding"],
        onCall: (call) => recordAICall(url, call),
      });
      if (parser) {
        tapResponseBody(response, parser);
      }
    } catch {
      return;
    }
  }

  private getBlockedHostname(
    args: unknown[],
    agent: Agent,
    module: "http" | "https"
  ): string | undefined {
    try {
      if (getRequestOptions(args)?.socketPath) {
        return undefined;
      }

      const url = getUrlFromHTTPRequestArgs(args, module);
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
    url: URL,
    port: number | undefined,
    module: "http" | "https"
  ): InterceptorResult {
    const hostname = normalizeHostname(url.hostname);

    const context = getContext();

    if (!context) {
      return undefined;
    }

    // Check if the hostname is inside the context
    const foundDirectSSRF = checkContextForSSRF({
      hostname: hostname,
      operation: `${module}.request`,
      context: context,
      port: port,
    });
    if (foundDirectSSRF) {
      return foundDirectSSRF;
    }

    // Check if the hostname is a private IP and if it's a redirect that was initiated by user input
    const foundSSRFRedirect = isRedirectToPrivateIP(url, context);
    if (foundSSRFRedirect) {
      return {
        operation: `${module}.request`,
        kind: "ssrf",
        source: foundSSRFRedirect.source,
        pathsToPayload: foundSSRFRedirect.pathsToPayload,
        metadata: {},
        payload: foundSSRFRedirect.payload,
      };
    }

    return undefined;
  }

  private inspectHttpRequest(args: unknown[], module: "http" | "https") {
    if (args.length <= 0) {
      return undefined;
    }

    const options = getRequestOptions(args);
    if (typeof options?.socketPath === "string" && options.socketPath) {
      return this.checkForPathTraversalInSocketPath(args, module);
    }

    const url = getUrlFromHTTPRequestArgs(args, module);
    if (!url) {
      return undefined;
    }

    if (url.hostname.length > 0) {
      const attack = this.inspectHostname(url, getPortFromURL(url), module);
      if (attack) {
        return attack;
      }
    }

    return undefined;
  }

  private checkForPathTraversalInSocketPath(
    args: unknown[],
    module: "http" | "https"
  ): InterceptorResult {
    const options = getRequestOptions(args);
    const context = getContext();

    if (
      !options ||
      typeof options.socketPath !== "string" ||
      options.socketPath.length === 0 ||
      !context
    ) {
      return undefined;
    }

    const foundPathTraversal = checkContextForPathTraversal({
      filename: options.socketPath,
      operation: `${module}.request`,
      context: context,
    });

    if (foundPathTraversal) {
      return foundPathTraversal;
    }

    return undefined;
  }

  private monitorDNSLookups(
    args: unknown[],
    agent: Agent,
    module: "http" | "https"
  ): unknown[] {
    const context = getContext();

    if (!context) {
      return args;
    }

    const optionObj = args.find((arg): arg is RequestOptions =>
      isOptionsObject(arg)
    );

    const url = getUrlFromHTTPRequestArgs(args, module);
    const stackTraceCallingLocation = new Error();

    if (!optionObj) {
      const newOpts = {
        lookup: inspectDNSLookupCalls(
          lookup,
          agent,
          module,
          `${module}.request`,
          url,
          stackTraceCallingLocation
        ),
      };

      // You can also pass on response event handler as a callback as the second argument
      // But if the options object is added at the third position, it will be ignored
      if (args.length === 2 && typeof args[1] === "function") {
        return [args[0], newOpts, args[1]];
      }

      return args.concat(newOpts);
    }

    let nativeLookup: NonNullable<RequestOptions["lookup"]> = lookup;
    if ("lookup" in optionObj && typeof optionObj.lookup === "function") {
      // If the user has passed a custom lookup function, we'll use that instead
      nativeLookup = optionObj.lookup;
    }

    optionObj.lookup = inspectDNSLookupCalls(
      nativeLookup,
      agent,
      module,
      `${module}.request`,
      url,
      stackTraceCallingLocation
    ) as NonNullable<RequestOptions["lookup"]>;

    return args;
  }

  private handleResponseFinish({
    request,
    response,
  }: {
    request: ClientRequest;
    response: IncomingMessage;
  }) {
    const url = this.requestUrls.get(request);
    this.requestUrls.delete(request);
    if (!url) {
      return;
    }

    this.captureAIResponse(url, request, response);

    const context = getContext();
    if (!context) {
      return;
    }

    try {
      // Copy the URL because the hostname gets normalized
      onHTTPResponse(new URL(url.href), response, context);
    } catch {
      // Ignore errors
    }
  }

  private subscribeToResponses() {
    const { subscribe } =
      require("diagnostics_channel") as typeof import("diagnostics_channel");

    // diagnostics_channel.subscribe(...) was added in Node.js 16.17.0 and 18.7.0 (not available in 17.x),
    if (typeof subscribe !== "function") {
      return;
    }

    subscribe("http.client.response.finish", (message) =>
      this.handleResponseFinish(
        message as { request: ClientRequest; response: IncomingMessage }
      )
    );
  }

  private rememberRequestUrl(
    args: unknown[],
    request: unknown,
    module: "http" | "https"
  ) {
    if (typeof request !== "object" || request === null) {
      return request;
    }

    const url = getUrlFromHTTPRequestArgs(args, module);
    if (url) {
      this.requestUrls.set(request, url);
    }

    return request;
  }

  wrap(hooks: Hooks) {
    const modules = ["http", "https"] as const;
    const methods = ["request", "get"] as const;
    const agent = getInstance();

    if (!agent) {
      return;
    }

    this.subscribeToResponses();

    for (const module of modules) {
      hooks.addBuiltinModule(module).onRequire((exports, pkgInfo) => {
        for (const method of methods) {
          wrapExport(exports, method, pkgInfo, {
            kind: "outgoing_http_op",
            // Whenever a request is made, we'll check the hostname whether it's a private IP
            inspectArgs: (args) => this.inspectHttpRequest(args, module),
            // Whenever a request is made, we'll modify the options to pass a custom lookup function
            // that will inspect resolved IP address (and thus preventing TOCTOU attacks)
            modifyArgs: (args, agent) =>
              this.monitorDNSLookups(args, agent, module),
            // Remember where the request is going to, used to detect redirects
            modifyReturnValue: (args, returnValue) =>
              this.rememberRequestUrl(args, returnValue, module),
          });

          // Not part of inspectArgs, outbound rules also apply when attack checks are skipped
          wrap(exports, method, (original) => {
            const getBlockedHostname = (args: unknown[]) =>
              this.getBlockedHostname(args, agent, module);

            return function wrapped() {
              const hostname = getBlockedHostname(Array.from(arguments));
              if (hostname) {
                throw cleanError(
                  new Error(
                    `Zen has blocked an outbound connection: ${module}.request(...) to ${escapeHTML(hostname)}`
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
      });
    }
  }
}
