import { isIP } from "node:net";
import { extractIPv4FromMapped } from "../../helpers/extractIPv4FromMapped";

export function normalizeIP(ip: string): string | undefined {
  const version = isIP(ip);
  // Node 16's URL parser drops zone ids instead of throwing
  if (version === 0 || ip.includes("%")) {
    return undefined;
  }

  if (version === 4) {
    return ip;
  }

  const mapped = extractIPv4FromMapped(ip);
  if (mapped) {
    return mapped;
  }

  try {
    return new URL(`http://[${ip}]`).hostname.slice(1, -1);
  } catch {
    return undefined;
  }
}
