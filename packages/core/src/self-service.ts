import type { AliasId, CallerId } from "./ids.js";
import type { App, ModelAlias, Person, Result } from "./types.js";

export const MAX_APPS_PER_PERSON = 5;

export type SelfAppError =
  "owner_suspended" | "too_many_apps" | "grant_not_held" | "grant_retired";

export type SelfAppInput = {
  readonly id: CallerId;
  readonly name: string;
  readonly grants: readonly AliasId[];
  /** How many apps the owner already has, whoever made them. */
  readonly ownedApps: number;
  readonly aliases: readonly ModelAlias[];
};

/**
 * An app a person makes for themselves. It can never reach a model its owner
 * cannot, and it gets the owner's limit as its own, so each app can spend that
 * much again.
 */
export function newOwnedApp(
  owner: Person,
  { id, name, grants, ownedApps, aliases }: SelfAppInput,
): Result<App, SelfAppError> {
  const fail = (error: SelfAppError) => ({ ok: false, error }) as const;
  if (owner.status === "suspended") return fail("owner_suspended");
  if (ownedApps >= MAX_APPS_PER_PERSON) return fail("too_many_apps");
  if (!grants.every((grant) => owner.grants.includes(grant))) {
    return fail("grant_not_held");
  }
  const retired = aliases.some(
    (alias) => alias.status === "retired" && grants.includes(alias.id),
  );
  if (retired) return fail("grant_retired");
  return {
    ok: true,
    value: {
      kind: "app",
      id,
      name,
      ownerId: owner.id,
      grants,
      limit: owner.limit,
      status: "active",
    },
  };
}
