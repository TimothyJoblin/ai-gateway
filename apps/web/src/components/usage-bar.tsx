import type { Limit } from "@gateway/core";
import { CircleAlert, TriangleAlert } from "lucide-react";
import {
  formatPercent,
  formatTokens,
  meterLevel,
  timeUntil,
} from "../usage.js";

export type UsageBarProps = {
  readonly used: number;
  readonly limit: Limit | null;
  readonly resetAt: string | null;
  readonly now?: Date;
};

const NOTE = {
  near: { icon: TriangleAlert, text: "Near limit" },
  reached: { icon: CircleAlert, text: "Limit reached" },
} as const;

/** Tokens used in the current period, as a segmented meter. */
export function UsageBar({
  used,
  limit,
  resetAt,
  now = new Date(),
}: UsageBarProps) {
  const level = meterLevel(used, limit);
  if (limit === null) {
    return (
      <div className="usage usage-unlimited">
        <div className="usage-figures">
          <span>
            <strong>{formatTokens(used)}</strong> tokens this month
          </span>
        </div>
        <div className="meter meter-open" aria-hidden="true" />
        <div className="usage-foot">No limit</div>
      </div>
    );
  }
  const note =
    level === "near" || level === "reached" ? NOTE[level] : undefined;
  const share = Math.min(used / limit.tokens, 1) * 100;
  return (
    <div className={`usage usage-${level}`}>
      <div className="usage-figures">
        <span>
          <strong>{formatTokens(used)}</strong> of {formatTokens(limit.tokens)}
        </span>
        <span className="usage-percent">
          {formatPercent(used, limit.tokens)}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: browsers cannot style a native meter into segments */}
      <div
        className="meter"
        role="meter"
        aria-label={`Tokens used this ${limit.period}`}
        aria-valuemin={0}
        aria-valuemax={limit.tokens}
        aria-valuenow={Math.min(used, limit.tokens)}
        aria-valuetext={`${formatTokens(used)} of ${formatTokens(limit.tokens)} tokens`}
      >
        <div
          className="meter-fill"
          style={{ width: used > 0 ? `max(${share}%, 4px)` : 0 }}
        />
      </div>
      <div className="usage-foot">
        {note && (
          <span className="usage-note">
            <note.icon size={14} aria-hidden="true" />
            {note.text}
          </span>
        )}
        {resetAt !== null && (
          <span title={new Date(resetAt).toUTCString()}>
            {limit.period === "day" ? "Daily" : "Monthly"}, resets in{" "}
            {timeUntil(resetAt, now)}
          </span>
        )}
      </div>
    </div>
  );
}
