import { randomBytes } from "node:crypto";
import { type AliasId, type CallerId, callerId } from "./ids.js";
import type { Caller, ModelAlias, Result } from "./types.js";

export type AliasChange =
  | { readonly type: "repoint"; readonly upstreamModel: string }
  | { readonly type: "deprecate" }
  | { readonly type: "retire"; readonly replacedBy: AliasId };

export type TransitionError =
  | "already_retired"
  | "not_deprecated"
  | "unknown_replacement"
  | "self_replacement"
  | "retired_replacement"
  | "provider_mismatch";

/**
 * An alias moves active, deprecated, retired, one step at a time and never
 * back. Asking for the state it is already in returns it unchanged, so a
 * retried request succeeds.
 */
export function transitionAlias(
  alias: ModelAlias,
  change: AliasChange,
  aliases: readonly ModelAlias[],
): Result<ModelAlias, TransitionError> {
  const fail = (error: TransitionError) => ({ ok: false, error }) as const;
  const to = (value: ModelAlias) => ({ ok: true, value }) as const;

  if (alias.status === "retired") {
    return change.type === "retire" && change.replacedBy === alias.replacedBy
      ? to(alias)
      : fail("already_retired");
  }

  switch (change.type) {
    case "repoint":
      return to({ ...alias, upstreamModel: change.upstreamModel });
    case "deprecate":
      return to({ ...alias, status: "deprecated" });
    case "retire": {
      if (alias.status !== "deprecated") return fail("not_deprecated");
      if (change.replacedBy === alias.id) return fail("self_replacement");
      const replacement = aliases.find((a) => a.id === change.replacedBy);
      if (replacement === undefined) return fail("unknown_replacement");
      if (replacement.status === "retired") return fail("retired_replacement");
      if (replacement.provider !== alias.provider) {
        return fail("provider_mismatch");
      }
      return to({ ...alias, status: "retired", replacedBy: replacement.id });
    }
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
}

export type MoveError =
  | "unknown_from"
  | "unknown_to"
  | "same_alias"
  | "retired_target"
  | "provider_mismatch";

/**
 * Swaps the grant `from` for `to` on every caller that holds it. Returns only
 * the callers that changed. A caller's SDK speaks one API, so both aliases
 * must share a provider.
 */
export function moveGrants(
  callers: readonly Caller[],
  from: AliasId,
  to: AliasId,
  aliases: readonly ModelAlias[],
): Result<Caller[], MoveError> {
  const fail = (error: MoveError) => ({ ok: false, error }) as const;
  const source = aliases.find((a) => a.id === from);
  if (source === undefined) return fail("unknown_from");
  const target = aliases.find((a) => a.id === to);
  if (target === undefined) return fail("unknown_to");
  if (from === to) return fail("same_alias");
  if (target.status === "retired") return fail("retired_target");
  if (source.provider !== target.provider) return fail("provider_mismatch");

  const moved = callers
    .filter((caller) => caller.grants.includes(from))
    .map((caller) => ({
      ...caller,
      grants: [
        ...new Set(caller.grants.map((grant) => (grant === from ? to : grant))),
      ],
    }));
  return { ok: true, value: moved };
}

const SLUG_LENGTH = 40;

/** A readable id: the name's slug plus a short random suffix. */
export function newCallerId(
  name: string,
  suffix: string = randomBytes(4).toString("hex"),
): CallerId {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, SLUG_LENGTH)
    .replace(/-$/, "");
  return callerId(`${slug || "caller"}-${suffix}`);
}
