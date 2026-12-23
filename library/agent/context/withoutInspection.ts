import { AsyncLocalStorage } from "async_hooks";

// Don't look up the async context until an app uses withoutInspection().
let skipInspectionStorage: AsyncLocalStorage<boolean> | undefined;
let warnedAboutInvalidCallback = false;

export function withoutInspection<T>(callback: () => T): T {
  if (typeof callback !== "function") {
    if (!warnedAboutInvalidCallback) {
      warnedAboutInvalidCallback = true;
      // oxlint-disable-next-line no-console
      console.warn(
        "Zen.withoutInspection: Expected a function. Pass a callback: () => yourCode()"
      );
    }
    return callback as unknown as T;
  }

  skipInspectionStorage ??= new AsyncLocalStorage<boolean>();
  return skipInspectionStorage.run(true, callback);
}

export function isInspectionDisabled(): boolean {
  return skipInspectionStorage?.getStore() === true;
}
