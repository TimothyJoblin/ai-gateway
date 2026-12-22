import type { Limit } from "@gateway/core";

/** At this share of the limit a caller shows as close to it. */
const NEAR = 0.8;

export type MeterLevel = "unlimited" | "under" | "near" | "reached";

export function meterLevel(used: number, limit: Limit | null): MeterLevel {
  if (limit === null) return "unlimited";
  // The gateway refuses a call once the used total is at the limit.
  if (used >= limit.tokens) return "reached";
  return used >= limit.tokens * NEAR ? "near" : "under";
}

const count = new Intl.NumberFormat("en-US");

export function formatTokens(tokens: number): string {
  return count.format(tokens);
}

export function formatPercent(used: number, tokens: number): string {
  const percent = (used / tokens) * 100;
  if (percent > 0 && percent < 1) return "<1%";
  // Rounding down, so 99.6% never reads as a full 100%.
  return `${Math.floor(percent)}%`;
}

export function timeUntil(resetAt: string, now: Date): string {
  const minutes = Math.max(
    0,
    Math.ceil((Date.parse(resetAt) - now.getTime()) / 60_000),
  );
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} days`;
}

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function formatDate(iso: string): string {
  return day.format(new Date(iso));
}
