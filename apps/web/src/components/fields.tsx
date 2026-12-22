import type { GrantView } from "@gateway/admin-api/contract";
import type { Limit, LimitPeriod } from "@gateway/core";
import { AliasStatusBadge } from "./alias-status-badge.js";

/** A limit while it is being typed. */
export type LimitDraft = {
  readonly limited: boolean;
  readonly tokens: string;
  readonly period: LimitPeriod;
};

export function limitDraft(limit: Limit | null): LimitDraft {
  return limit === null
    ? { limited: false, tokens: "", period: "month" }
    : { limited: true, tokens: String(limit.tokens), period: limit.period };
}

export function limitFromDraft(draft: LimitDraft): Limit | null {
  return draft.limited
    ? { tokens: Number(draft.tokens), period: draft.period }
    : null;
}

export function LimitFields({
  value,
  onChange,
}: {
  readonly value: LimitDraft;
  readonly onChange: (value: LimitDraft) => void;
}) {
  return (
    <div className="limit-fields">
      <label className="check">
        <input
          type="checkbox"
          checked={value.limited}
          onChange={(e) => onChange({ ...value, limited: e.target.checked })}
        />
        Limit tokens
      </label>
      {value.limited && (
        <div className="limit-row">
          <input
            type="number"
            min={1}
            step={1}
            required
            aria-label="Tokens"
            placeholder="100000"
            value={value.tokens}
            onChange={(e) => onChange({ ...value, tokens: e.target.value })}
          />
          <span>tokens per</span>
          <select
            aria-label="Period"
            value={value.period}
            onChange={(e) =>
              onChange({
                ...value,
                period: e.target.value === "day" ? "day" : "month",
              })
            }
          >
            <option value="day">day</option>
            <option value="month">month</option>
          </select>
        </div>
      )}
    </div>
  );
}

export function GrantFields({
  models,
  value,
  onChange,
}: {
  readonly models: readonly GrantView[];
  readonly value: readonly string[];
  readonly onChange: (value: string[]) => void;
}) {
  // A retired alias is only listed so that it can be taken away.
  const offered = models.filter(
    (m) => m.status !== "retired" || value.includes(m.id),
  );
  if (offered.length === 0) {
    return <p className="hint">No model aliases yet. Add one under Models.</p>;
  }
  return (
    <ul className="grant-list">
      {offered.map((model) => (
        <li key={model.id}>
          <label className="check">
            <input
              type="checkbox"
              checked={value.includes(model.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, model.id]
                    : value.filter((id) => id !== model.id),
                )
              }
            />
            <code>{model.id}</code>
          </label>
          {model.status !== "active" && <AliasStatusBadge alias={model} />}
        </li>
      ))}
    </ul>
  );
}
