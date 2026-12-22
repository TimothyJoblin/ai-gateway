import type { UsageState } from "../directory.js";
import { UsageBar } from "./usage-bar.js";

/** A caller's usage, which arrives after the caller does. */
export function Usage({ state }: { readonly state: UsageState }) {
  if (state === undefined) return <span className="hint">Loading usage…</span>;
  if (state === "failed") {
    return <span className="hint">Usage did not load</span>;
  }
  return (
    <UsageBar
      used={state.input + state.output}
      limit={state.limit}
      resetAt={state.resetAt}
    />
  );
}
