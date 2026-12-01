import { isIP } from "node:net";
import { extractIPv4FromMapped } from "../../helpers/extractIPv4FromMapped";

export function normalizeIP(ip: string): string | undefined {
  const version = isIP(ip);
  if (version === 0) {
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
