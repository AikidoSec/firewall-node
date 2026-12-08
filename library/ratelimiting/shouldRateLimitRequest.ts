import { Agent } from "../agent/Agent";
import { Endpoint } from "../agent/Config";
import { Context, updateContext } from "../agent/Context";
import { isLocalhostIP } from "../helpers/isLocalhostIP";
import { getIpRateLimitKey } from "./getIpRateLimitKey";
import { getRateLimitedEndpoint } from "./getRateLimitedEndpoint";

type Result =
  | {
      block: false;
    }
  | {
      block: true;
      trigger: "ip";
      endpoint: Endpoint;
      retryAfterSeconds: number;
    }
  | {
      block: true;
      trigger: "user";
      endpoint: Endpoint;
      retryAfterSeconds: number;
    }
  | {
      block: true;
      trigger: "group";
      endpoint: Endpoint;
      retryAfterSeconds: number;
    };

export function shouldRateLimitRequest(
  context: Readonly<Context>,
  agent: Agent
): Result {
  // Do not consume rate limit for the same request a second time
  // (Might happen if the user adds the middleware multiple times)
  if (context.consumedRateLimit) {
    return { block: false };
  }

  // We want to count the request only once
  updateContext(context, "consumedRateLimit", true);

  const endpoint = getRateLimitedEndpoint(context, agent.getConfig());

  if (!endpoint) {
    return { block: false };
  }

  const isProduction = process.env.NODE_ENV === "production";

  // Allow requests from localhost in development to be rate limited
  // In production, we don't want to rate limit localhost
  const isFromLocalhostInProduction =
    context.remoteAddress &&
    isLocalhostIP(context.remoteAddress) &&
    isProduction;

  if (isFromLocalhostInProduction) {
    return { block: false };
  }

  if (
    context.user &&
    agent.getConfig().isUserExcludedFromRateLimiting(context.user.id)
  ) {
    return { block: false };
  }

  const { maxRequests, windowSizeInMS } = endpoint.rateLimiting;

  if (context.rateLimitGroup) {
    const result = agent
      .getRateLimiter()
      .isAllowed(
        `${endpoint.method}:${endpoint.route}:group:${context.rateLimitGroup}`,
        windowSizeInMS,
        maxRequests
      );

    if (!result.allowed) {
      return {
        block: true,
        trigger: "group",
        endpoint,
        retryAfterSeconds: result.retryAfterSeconds,
      };
    }

    // Do not check IP or User rate limit if rateLimitGroup is set
    return { block: false };
  }

  if (context.user) {
    const result = agent
      .getRateLimiter()
      .isAllowed(
        `${endpoint.method}:${endpoint.route}:user:${context.user.id}`,
        windowSizeInMS,
        maxRequests
      );

    if (!result.allowed) {
      return {
        block: true,
        trigger: "user",
        endpoint,
        retryAfterSeconds: result.retryAfterSeconds,
      };
    }

    // Do not check IP rate limit if user is set
    return { block: false };
  }

  if (context.remoteAddress) {
    const ipKey = getIpRateLimitKey(
      context.remoteAddress,
      agent.getConfig().getGroupIPv6ByPrefixLength()
    );
    const result = agent
      .getRateLimiter()
      .isAllowed(
        `${endpoint.method}:${endpoint.route}:${ipKey}`,
        windowSizeInMS,
        maxRequests
      );

    if (!result.allowed) {
      return {
        block: true,
        trigger: "ip",
        endpoint,
        retryAfterSeconds: result.retryAfterSeconds,
      };
    }
  }

  return { block: false };
}
