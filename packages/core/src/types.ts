import type { AliasId, CallerId, ConnectionId, KeyHash } from "./ids.js";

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

/** An upstream API key, and where and how to use it. Never holds the key. */
export type Connection = {
  readonly id: ConnectionId;
  readonly name: string;
  readonly provider: Provider;
  readonly baseUrl: string;
  /** The key's last four characters, or empty for a short key. */
  readonly keyHint: string;
  readonly createdAt: string;
};

type AliasBase = {
  readonly id: AliasId;
  /** Always the connection's provider, when there is one. */
  readonly provider: Provider;
  readonly upstreamModel: string;
  /** Absent means the key named at deploy time. */
  readonly connectionId?: ConnectionId;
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
