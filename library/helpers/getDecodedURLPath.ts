import { safeDecodeURIComponent } from "./safeDecodeURIComponent";

/**
 * Returns the URL-decoded path of a request URL without query and fragment.
 * Unlike `tryParseURLPath`, the path is not normalized (`../` is kept).
 */
export function getDecodedURLPath(url: string): string {
  let end = url.length;

  const queryIndex = url.indexOf("?");
  if (queryIndex !== -1) {
    end = queryIndex;
  }

  const hashIndex = url.indexOf("#");
  if (hashIndex !== -1 && hashIndex < end) {
    end = hashIndex;
  }

  const path = end === url.length ? url : url.slice(0, end);

  if (path.includes("%")) {
    return safeDecodeURIComponent(path) ?? path;
  }

  return path;
}
