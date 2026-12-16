import { AsyncLocalStorage } from "async_hooks";

// Don't look up the async context until an app uses withoutInspection().
let skipInspectionStorage: AsyncLocalStorage<boolean> | undefined;

export function withoutInspection<T>(callback: () => T): T {
  skipInspectionStorage ??= new AsyncLocalStorage<boolean>();
  return skipInspectionStorage.run(true, callback);
}

export function isInspectionDisabled(): boolean {
  return skipInspectionStorage?.getStore() === true;
}
