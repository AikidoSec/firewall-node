import { getContext } from "../../agent/Context";
import { recordError } from "../../agent/signals/recordError";

export function observeError(
  _request: unknown,
  _reply: unknown,
  error: unknown,
  done: Function
) {
  try {
    recordError(getContext(), error);
  } finally {
    done();
  }
}
