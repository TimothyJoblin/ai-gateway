import { type PeriodKey, periodKeyFromString } from "./ids.js";
import type { LimitPeriod } from "./types.js";

export function periodKey(period: LimitPeriod, now: Date): PeriodKey {
  const iso = now.toISOString();
  return periodKeyFromString(
    period === "day" ? iso.slice(0, 10) : iso.slice(0, 7),
  );
}

export function resetAt(period: LimitPeriod, now: Date): Date {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return period === "day"
    ? new Date(Date.UTC(year, month, now.getUTCDate() + 1))
    : new Date(Date.UTC(year, month + 1, 1));
}
