import type { AliasId, CallerId, KeyHash } from "./ids.js";

export type Provider = "anthropic" | "openai";
export type CallerKind = "person" | "app";
export type LimitPeriod = "day" | "month";
export type CallerStatus = "active" | "suspended";

export type Limit = {
  readonly tokens: number;
  readonly period: LimitPeriod;
};

type CallerBase = {
  readonly id: CallerId;
  readonly name: string;
  readonly grants: readonly AliasId[];
  readonly limit: Limit | null;
  readonly status: CallerStatus;
};

export type Person = CallerBase & {
  readonly kind: "person";
  readonly cognitoSub: string;
};

export type App = CallerBase & {
  readonly kind: "app";
  readonly ownerId: CallerId;
};

export type Caller = Person | App;

type AliasBase = {
  readonly id: AliasId;
  readonly provider: Provider;
  readonly upstreamModel: string;
};

export type ModelAlias =
  | (AliasBase & { readonly status: "active" | "deprecated" })
  | (AliasBase & {
      readonly status: "retired";
      readonly replacedBy?: AliasId;
    });

export type ApiKeyRecord = {
  readonly hash: KeyHash;
  readonly callerId: CallerId;
  readonly prefix: string;
  readonly createdAt: string;
  readonly revokedAt?: string;
};

export type Usage = {
  readonly input: number;
  readonly output: number;
};

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };
