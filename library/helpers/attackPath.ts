import { isPlainObject } from "./isPlainObject";
import { safeDecodeURIComponent } from "./safeDecodeURIComponent";
import { tryDecodeAsJWT } from "./tryDecodeAsJWT";

// Default match count to return
const DEFAULT_MATCH_COUNT = 1;

// Maximum depth to traverse
const MAX_DEPTH = 30;

// Maximum array length to traverse
const MAX_ARRAY_LENGTH = 100;

const MAX_URL_DECODE_DEPTH = 5;

export type PathPart =
  | { type: "jwt" }
  | { type: "object"; key: string }
  | { type: "array"; index: number };

export function buildPathToPayload(pathToPayload: readonly PathPart[]): string {
  if (pathToPayload.length === 0) {
    return ".";
  }

  return pathToPayload.reduce((acc, part) => {
    if (part.type === "jwt") {
      return `${acc}<jwt>`;
    }

    if (part.type === "object") {
      return `${acc}.${part.key}`;
    }

    if (part.type === "array") {
      return `${acc}.[${part.index}]`;
    }
    /* c8 ignore next */
    return acc;
  }, "");
}

class Matches {
  private readonly matches: PathPart[][] = [];

  constructor(private readonly max: number) {
    if (max < 1) {
      throw new Error("Max must be greater than 0");
    }
  }

  add(path: PathPart[]) {
    this.matches.push(path);
  }

  getMatches() {
    return this.matches;
  }

  found() {
    return this.matches.length >= this.max;
  }
}

function matchesURLDecodedValue(
  value: string,
  payloadLowercase: string
): boolean {
  let current = value;
  for (let i = 0; i < MAX_URL_DECODE_DEPTH; i++) {
    if (current.length < 3 || !current.includes("%")) {
      break;
    }

    const decoded = safeDecodeURIComponent(current);
    if (!decoded || decoded === current) {
      break;
    }

    if (decoded.toLowerCase() === payloadLowercase) {
      return true;
    }
    current = decoded;
  }

  return false;
}

export function getPathsToPayload(
  attackPayload: string,
  obj: unknown,
  matchCount = DEFAULT_MATCH_COUNT
): PathPart[][] {
  const matches = new Matches(matchCount);
  const attackPayloadLowercase = attackPayload.toLowerCase();

  // oxlint-disable-next-line eslint/complexity
  const traverse = (value: unknown, path: PathPart[] = [], depth = 0) => {
    if (matches.found() || depth > MAX_DEPTH) {
      return;
    }

    if (typeof value === "string") {
      if (
        value.toLowerCase() === attackPayloadLowercase ||
        matchesURLDecodedValue(value, attackPayloadLowercase)
      ) {
        matches.add(path);
        return;
      }

      const jwt = tryDecodeAsJWT(value);
      if (jwt.jwt) {
        traverse(jwt.object, path.concat({ type: "jwt" }), depth + 1);
      }
    }

    if (Array.isArray(value)) {
      try {
        if (
          value.length > 1 &&
          value.length < MAX_ARRAY_LENGTH &&
          value.join().toLowerCase() === attackPayloadLowercase
        ) {
          matches.add(path);
          return;
        }
      } catch {
        // Ignore deeply nested arrays that overflow during native join recursion.
      }

      for (const [index, item] of value.entries()) {
        if (matches.found() || index > MAX_ARRAY_LENGTH) {
          break;
        }

        traverse(item, path.concat({ type: "array", index }), depth + 1);
      }
    }

    if (isPlainObject(value)) {
      for (const key in value) {
        if (matches.found()) {
          break;
        }

        const keyPath = path.concat({ type: "object", key });

        if (key.toLowerCase() === attackPayloadLowercase) {
          matches.add(keyPath);
          continue;
        }

        traverse(value[key], keyPath, depth + 1);
      }
    }
  };

  traverse(obj);

  return matches.getMatches();
}
