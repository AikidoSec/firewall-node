import type { Request } from "express";
import { Context } from "../../agent/Context";
import { buildRouteFromURL } from "../../helpers/buildRouteFromURL";
import { getIPAddressFromRequest } from "../../helpers/getIPAddressFromRequest";
import { tryParseURL } from "../../helpers/tryParseURL";
import { isTrustedProxyRequest } from "../../helpers/trustProxy";

/**
 * For absolute-form targets (`GET http://host/path HTTP/1.1`) `originalUrl` contains scheme and host.
 * Express routes these fine, but we prepend protocol and host ourselves, so strip them.
 */
function getPathAndQuery(originalUrl: string): string {
  if (originalUrl.startsWith("/")) {
    return originalUrl;
  }

  const parsed = tryParseURL(originalUrl);
  return parsed ? parsed.pathname + parsed.search : originalUrl;
}

export function contextFromRequest(req: Request): Context {
  const url =
    req.protocol + "://" + req.get("host") + getPathAndQuery(req.originalUrl);
  const rawRemoteAddress = req.socket?.remoteAddress;

  return {
    method: req.method,
    remoteAddress: getIPAddressFromRequest({
      headers: req.headers,
      remoteAddress: rawRemoteAddress,
    }),
    isBehindTrustedProxy: isTrustedProxyRequest(rawRemoteAddress),
    body: req.body ? req.body : undefined,
    url: url,
    headers: req.headers,
    routeParams: req.params,
    query: req.query,
    /* c8 ignore next */
    cookies: req.cookies ? req.cookies : {},
    source: "express",
    route: buildRouteFromURL(req.originalUrl),
    subdomains: req.subdomains,
  };
}
