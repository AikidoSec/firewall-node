import { isIPv6 } from "net";
import { v6AddrToBytes } from "../helpers/ip-matcher/parse";

export function getIpRateLimitBucket(ip: string): string {
  if (!ip.includes(":") || !isIPv6(ip)) {
    return ip;
  }

  const bytes = v6AddrToBytes(ip);
  if (!bytes) {
    return ip;
  }

  // IPv4-mapped IPv6 addresses (e.g. ::ffff:192.0.2.1) use the IPv4 bucket.
  // extractIPv4FromMapped would parse the IP again.
  if (
    bytes[10] === 0xff &&
    bytes[11] === 0xff &&
    bytes.slice(0, 10).every((byte) => byte === 0)
  ) {
    return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
  }

  const prefix = Buffer.from(bytes).toString("hex", 0, 8);
  return `${prefix}/64`;
}
