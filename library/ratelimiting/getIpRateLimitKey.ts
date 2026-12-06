import { isIPv6 } from "net";
import { Address } from "../helpers/ip-matcher/Address";

export function getIpRateLimitKey(ip: string, prefixLength: number): string {
  if (prefixLength === 128 || !isIPv6(ip)) {
    return `ip:${ip}`;
  }

  const address = new Address(ip);
  if (!address.isIPv6()) {
    return `ip:${ip}`;
  }

  const bytes = address.bytes();
  if (
    bytes[10] === 0xff &&
    bytes[11] === 0xff &&
    bytes.slice(0, 10).every((byte) => byte === 0)
  ) {
    return `ip:${ip}`;
  }

  address.applySubnetMask(prefixLength);
  const prefix = Buffer.from(bytes).toString("hex");
  return `ipv6-subnet:${prefix}/${prefixLength}`;
}
