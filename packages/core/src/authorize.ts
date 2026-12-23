import type { AliasId, CallerId, ConnectionId, PeriodKey } from "./ids.js";
import { periodKey, resetAt } from "./periods.js";
import type {
  ApiKeyRecord,
  Caller,
  ModelAlias,
  Provider,
  Result,
  Usage,
} from "./types.js";

export type DenyReason =
  | "bad_key"
  | "revoked_key"
  | "suspended"
  | "unknown_model"
  | "no_grant"
  | "wrong_endpoint"
  | "retired"
  | "over_limit";

export type Decision =
  | {
      readonly ok: true;
      readonly provider: Provider;
      readonly upstreamModel: string;
      readonly connectionId?: ConnectionId;
      readonly periodKey: PeriodKey;
      readonly deprecated: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: DenyReason;
      readonly replacedBy?: AliasId;
      readonly resetAt?: Date;
    };

export type AuthorizeInput = {
  readonly caller: Caller;
  readonly alias: ModelAlias | undefined;
  readonly requestedModel: string;
  readonly endpoint: Provider;
  readonly usage: Usage;
  readonly now: Date;
};

export function checkKey(
  record: ApiKeyRecord | undefined,
): Result<CallerId, "bad_key" | "revoked_key"> {
  if (record === undefined) return { ok: false, error: "bad_key" };
  if (record.revokedAt !== undefined) {
    return { ok: false, error: "revoked_key" };
  }
  return { ok: true, value: record.callerId };
}

export function usagePeriodKey(caller: Caller, now: Date): PeriodKey {
  return periodKey(caller.limit?.period ?? "month", now);
}

function deny(
  reason: DenyReason,
  extra: { replacedBy?: AliasId; resetAt?: Date } = {},
): Decision {
  return { ok: false, reason, ...extra };
}

export function authorize(input: AuthorizeInput): Decision {
  const { caller, alias, requestedModel, endpoint, usage, now } = input;

  if (caller.status === "suspended") return deny("suspended");
  if (alias === undefined || alias.id !== requestedModel) {
    return deny("unknown_model");
  }
  if (alias.provider !== endpoint) return deny("wrong_endpoint");

  let deprecated: boolean;
  switch (alias.status) {
    case "retired":
      return deny(
        "retired",
        alias.replacedBy === undefined ? {} : { replacedBy: alias.replacedBy },
      );
    case "deprecated":
      deprecated = true;
      break;
    case "active":
      deprecated = false;
      break;
    default: {
      const _exhaustive: never = alias;
      return _exhaustive;
    }
  }

  if (!caller.grants.includes(alias.id)) return deny("no_grant");

  const { limit } = caller;
  if (limit !== null && usage.input + usage.output >= limit.tokens) {
    return deny("over_limit", { resetAt: resetAt(limit.period, now) });
  }

  return {
    ok: true,
    provider: alias.provider,
    upstreamModel: alias.upstreamModel,
    ...(alias.connectionId === undefined
      ? {}
      : { connectionId: alias.connectionId }),
    periodKey: usagePeriodKey(caller, now),
    deprecated,
  };
}
