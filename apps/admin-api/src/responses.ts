// The JSON the admin API takes and returns. The handlers check their replies
// against these, and the web page reads them, so the two cannot drift.
import type { ApiKeyRecord, Caller, ModelAlias, Usage } from "@gateway/core";
import type { z } from "zod";
import type {
  aliasPatch,
  callerPatch,
  newAlias,
  newCaller,
} from "./schemas.js";

export type NewCallerRequest = z.input<typeof newCaller>;
export type CallerPatchRequest = z.input<typeof callerPatch>;
export type NewAliasRequest = z.input<typeof newAlias>;
export type AliasPatchRequest = z.input<typeof aliasPatch>;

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
export type ModelsResponse = { readonly models: readonly ModelAlias[] };
export type MoveResponse = { readonly moved: number };
export type ErrorResponse = {
  readonly error: { readonly code: string; readonly message: string };
};
