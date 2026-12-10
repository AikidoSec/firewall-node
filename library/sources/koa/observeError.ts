import { getContext } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";

export function observeError(error: unknown) {
  recordError(getContext(), error);
}
