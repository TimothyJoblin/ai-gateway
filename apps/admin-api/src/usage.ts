import {
  type Caller,
  type PeriodKey,
  resetAt,
  usagePeriodKey,
} from "@gateway/core";
import type { UsageResponse } from "./responses.js";
import type { AdminDeps } from "./store.js";

/** A caller's tokens in one period, the current one unless named. */
export async function usageOf(
  { store, now }: AdminDeps,
  caller: Caller,
  period?: PeriodKey,
): Promise<UsageResponse> {
  const at = now();
  const periodKey = period ?? usagePeriodKey(caller, at);
  const { input, output } = await store.getUsage(caller.id, periodKey);
  const { limit } = caller;
  return {
    periodKey,
    input,
    output,
    limit,
    resetAt: limit === null ? null : resetAt(limit.period, at).toISOString(),
  };
}
