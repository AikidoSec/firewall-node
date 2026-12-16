import { safeDecodeURIComponent } from "./safeDecodeURIComponent";

/**
 * Returns the URL-decoded path of a request URL without query and fragment.
 * Unlike `tryParseURLPath`, the path is not normalized (`../` is kept).
 */
export function getDecodedURLPath(url: string): string {
  let start = 0;

  if (url.charCodeAt(0) !== 47 /* "/" */) {
    const schemeEnd = url.indexOf("://");
    if (schemeEnd !== -1) {
      start = url.indexOf("/", schemeEnd + 3);
      if (start === -1) {
        return "";
      }
    }
  }

  let end = url.length;

  const queryIndex = url.indexOf("?", start);
  if (queryIndex !== -1) {
    end = queryIndex;
  }

  const hashIndex = url.indexOf("#", start);
  if (hashIndex !== -1 && hashIndex < end) {
    end = hashIndex;
  }

  const path = start === 0 && end === url.length ? url : url.slice(start, end);

  if (path.includes("%")) {
    return safeDecodeURIComponent(path) ?? path;
  }

  return path;
}
