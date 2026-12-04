import { Context } from "../../agent/Context";
import { InterceptorResult } from "../../agent/hooks/InterceptorResult";
import { isCapturingStack } from "../../helpers/captureStack";
import { getPathsToPayload } from "../../helpers/attackPath";
import { extractPathStringsFromUserInputCached } from "../../helpers/extractPathStringsFromUserInputCached";
import { getSourceForUserString } from "../../helpers/getSourceForUserString";
import { detectPathTraversal } from "./detectPathTraversal";
import { containsUnsafePathParts } from "./containsUnsafePathParts";
import { isAbsolute } from "node:path";

/**
 * This function goes over all the different input types in the context and checks
 * if it possibly implies Path Traversal, if so the function returns an InterceptorResult
 */
export function checkContextForPathTraversal({
  filename,
  operation,
  context,
  checkPathStart = true,
}: {
  filename: string | URL | Uint8Array;
  operation: string;
  context: Context;
  checkPathStart?: boolean;
}): InterceptorResult {
  if (isCapturingStack()) {
    // Triggered by Node's source map support while we build a stack trace
    return;
  }

  const isUrl = filename instanceof URL;
  const pathString = pathToString(filename);
  if (!pathString) {
    return;
  }

  // Performance: skip extracting user input if the filename can't match.
  // URLs are excluded, their pathname is normalized but input can still match.
  if (
    !isUrl &&
    !containsUnsafePathParts(pathString) &&
    !isAbsolute(pathString)
  ) {
    return;
  }

  for (const str of extractPathStringsFromUserInputCached(context)) {
    if (detectPathTraversal(pathString, str, checkPathStart, isUrl)) {
      const source = getSourceForUserString(context, str);
      if (!source) {
        continue;
      }

      // Ignore absolute path traversal for the url source.
      // E.g. a server could be serving a file at /app/index.html, and a request to /app/index.html should not be blocked.
      // This does not skip relative path traversal checks for the url source
      if (
        checkPathStart &&
        source === "url" &&
        !detectPathTraversal(pathString, str, false, isUrl)
      ) {
        continue;
      }

      return {
        operation: operation,
        kind: "path_traversal",
        source: source,
        pathsToPayload: getPathsToPayload(str, context[source]),
        metadata: {
          filename: pathString,
        },
        payload: str,
      };
    }
  }
}

/**
 * Convert a fs path argument (string, Buffer, Uint8Array, URL) to a string
 */
function pathToString(path: string | Uint8Array | URL): string | undefined {
  if (typeof path === "string") {
    return path;
  }

  if (path instanceof URL) {
    return path.pathname;
  }

  // Buffer is a subclass of Uint8Array, Node.js accepts both as a path
  if (path instanceof Uint8Array) {
    try {
      return new TextDecoder("utf-8", {
        fatal: true,
      }).decode(path);
    } catch {
      return undefined;
    }
  }

  return undefined;
}
