import { cleanupStackTrace } from "./cleanupStackTrace";
import { getLibraryRoot } from "./getLibraryRoot";
import { markAsZenError } from "./zenError";

// Cleans up the error stack trace by removing all the lines that are part of the library.
// e.g. useful to hide the module patching if we throw an error on a detected attack.
// Only used for errors that Zen throws itself
export function cleanError(err: Error) {
  markAsZenError(err);

  if (err.stack) {
    err.stack = cleanupStackTrace(err.stack, getLibraryRoot());
  }

  return err;
}
