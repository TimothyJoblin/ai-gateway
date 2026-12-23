declare const callerIdBrand: unique symbol;
declare const aliasIdBrand: unique symbol;
declare const keyHashBrand: unique symbol;
declare const periodKeyBrand: unique symbol;
declare const connectionIdBrand: unique symbol;

export type CallerId = string & { readonly [callerIdBrand]: true };
export type AliasId = string & { readonly [aliasIdBrand]: true };
export type ConnectionId = string & { readonly [connectionIdBrand]: true };
export type KeyHash = string & { readonly [keyHashBrand]: true };
export type PeriodKey = string & { readonly [periodKeyBrand]: true };

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const KEY_HASH_PATTERN = /^[0-9a-f]{64}$/;
const PERIOD_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

function invalid(what: string, value: string): never {
  throw new TypeError(`invalid ${what}: ${JSON.stringify(value)}`);
}

export function callerId(value: string): CallerId {
  if (!ID_PATTERN.test(value)) invalid("caller id", value);
  return value as CallerId;
}

export function aliasId(value: string): AliasId {
  if (!ID_PATTERN.test(value)) invalid("alias id", value);
  return value as AliasId;
}

export function connectionId(value: string): ConnectionId {
  if (!ID_PATTERN.test(value)) invalid("connection id", value);
  return value as ConnectionId;
}

export function keyHash(value: string): KeyHash {
  if (!KEY_HASH_PATTERN.test(value)) invalid("key hash", value);
  return value as KeyHash;
}

export function periodKeyFromString(value: string): PeriodKey {
  if (!PERIOD_KEY_PATTERN.test(value)) invalid("period key", value);
  return value as PeriodKey;
}
