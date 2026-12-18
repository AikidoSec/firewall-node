import { getRawURLPath } from "./getRawURLPath";
import { safeDecodeURIComponent } from "./safeDecodeURIComponent";

/**
 * Returns the URL-decoded path of a request URL without query and fragment.
 * Unlike `tryParseURLPath`, the path is not normalized (`../` is kept).
 */
export function getDecodedURLPath(url: string): string {
  const path = getRawURLPath(url);

  if (path.includes("%")) {
    return safeDecodeURIComponent(path) ?? path;
  }

  return path;
}
