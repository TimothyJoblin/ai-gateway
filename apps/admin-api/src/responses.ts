// The JSON the admin API takes and returns. The handlers check their replies
// against these, and the web page reads them, so the two cannot drift.
import type {
  ApiKeyRecord,
  Caller,
  Connection,
  ModelAlias,
  Person,
  Usage,
} from "@gateway/core";
import type { z } from "zod";
import type {
  aliasPatch,
  callerPatch,
  connectionPatch,
  newAlias,
  newCaller,
  newConnection,
} from "./schemas.js";
import type { PoolUser } from "./store.js";

export type NewCallerRequest = z.input<typeof newCaller>;
export type CallerPatchRequest = z.input<typeof callerPatch>;
export type NewAliasRequest = z.input<typeof newAlias>;
export type AliasPatchRequest = z.input<typeof aliasPatch>;
export type NewConnectionRequest = z.input<typeof newConnection>;
export type ConnectionPatchRequest = z.input<typeof connectionPatch>;

/** A key as admins see it. The hash stays in the table. */
export type KeyView = Pick<ApiKeyRecord, "prefix" | "createdAt" | "revokedAt">;

export type CallersResponse = { readonly callers: readonly Caller[] };
export type KeysResponse = { readonly keys: readonly KeyView[] };
export type CreatedKeyResponse = {
  readonly key: string;
  readonly prefix: string;
};
export type UsageResponse = Usage & {
  readonly periodKey: string;
  readonly limit: Caller["limit"];
  readonly resetAt: string | null;
};
/** `callerId` is the person who already stands for this user. */
export type UserView = PoolUser & { readonly callerId?: string };
export type UsersResponse = { readonly users: readonly UserView[] };
export type ModelsResponse = { readonly models: readonly ModelAlias[] };
export type ConnectionsResponse = {
  readonly connections: readonly Connection[];
};
export type MoveResponse = { readonly moved: number };
export type ErrorResponse = {
  readonly error: { readonly code: string; readonly message: string };
};

// Self-service. Staff see their grants' names and states, not the upstream
// models and keys behind them.
type WithoutUpstream<T> = T extends unknown
  ? Omit<T, "upstreamModel" | "connectionId">
  : never;
export type GrantView = WithoutUpstream<ModelAlias>;

export type MeResponse = {
  readonly person: Pick<Person, "id" | "name" | "status">;
  readonly grants: readonly GrantView[];
  readonly usage: UsageResponse;
};
export type MyAppView = Pick<Caller, "id" | "name" | "status"> & {
  readonly grants: readonly GrantView[];
  readonly usage: UsageResponse;
};
export type MyAppsResponse = {
  readonly apps: readonly MyAppView[];
};
/** The 403 for a signed-in user whom no caller stands for yet. */
export type NoCallerResponse = ErrorResponse & { readonly sub: string };
