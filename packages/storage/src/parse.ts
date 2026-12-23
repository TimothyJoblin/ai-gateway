import {
  type ApiKeyRecord,
  aliasId,
  type Caller,
  type Connection,
  callerId,
  connectionId,
  keyHash,
  type Limit,
  type ModelAlias,
  type Usage,
} from "@gateway/core";
import type { TableId } from "./tables.js";

export class RowParseError extends Error {
  override readonly name = "RowParseError";
  readonly table: TableId;
  readonly key: string;
  readonly reason: string;

  constructor(table: TableId, key: string, reason: string) {
    super(`malformed ${table} row ${key}: ${reason}`);
    this.table = table;
    this.key = key;
    this.reason = reason;
  }
}

type Row = Readonly<Record<string, unknown>>;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reader(table: TableId, key: string, item: unknown) {
  const fail = (reason: string): never => {
    throw new RowParseError(table, key, reason);
  };
  if (!isRow(item)) return fail("item is not an object");
  const row = item;

  const string = (field: string): string => {
    const value = row[field];
    return typeof value === "string"
      ? value
      : fail(`${field} must be a string`);
  };
  const count = (field: string): number => {
    const value = row[field];
    return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0
      ? value
      : fail(`${field} must be a non-negative integer`);
  };
  const oneOf = <const T extends string>(
    field: string,
    allowed: readonly T[],
  ): T => {
    const value = string(field);
    const match = allowed.find((candidate) => candidate === value);
    return match ?? fail(`${field} must be one of ${allowed.join(", ")}`);
  };
  const id = <T>(value: string, make: (raw: string) => T, field: string): T => {
    try {
      return make(value);
    } catch (error) {
      if (error instanceof TypeError) return fail(`${field}: ${error.message}`);
      throw error;
    }
  };
  const idField = <T>(field: string, make: (raw: string) => T): T =>
    id(string(field), make, field);

  return { row, fail, string, count, oneOf, id, idField };
}

function parseLimit(
  value: unknown,
  fail: (reason: string) => never,
): Limit | null {
  if (value === null) return null;
  if (!isRow(value)) return fail("limit must be null or an object");
  const { tokens, period } = value;
  if (
    typeof tokens !== "number" ||
    !Number.isSafeInteger(tokens) ||
    tokens < 0
  ) {
    return fail("limit.tokens must be a non-negative integer");
  }
  if (period !== "day" && period !== "month") {
    return fail("limit.period must be day or month");
  }
  return { tokens, period };
}

export function parseCaller(item: unknown, key: string): Caller {
  const r = reader("callers", key, item);
  const grantsRaw = r.row.grants;
  if (!Array.isArray(grantsRaw)) return r.fail("grants must be a list");
  const grants = grantsRaw.map((grant: unknown) =>
    typeof grant === "string"
      ? r.id(grant, aliasId, "grants")
      : r.fail("grants must hold strings"),
  );
  if (!("limit" in r.row)) return r.fail("limit is missing");
  const base = {
    id: r.idField("id", callerId),
    name: r.string("name"),
    grants,
    limit: parseLimit(r.row.limit, r.fail),
    status: r.oneOf("status", ["active", "suspended"]),
  };
  const kind = r.oneOf("kind", ["person", "app"]);
  switch (kind) {
    case "person":
      return { ...base, kind, cognitoSub: r.string("cognitoSub") };
    case "app":
      return { ...base, kind, ownerId: r.idField("ownerId", callerId) };
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function parseAlias(item: unknown, key: string): ModelAlias {
  const r = reader("models", key, item);
  const base = {
    id: r.idField("id", aliasId),
    provider: r.oneOf("provider", ["anthropic", "openai"]),
    upstreamModel: r.string("upstreamModel"),
    ...(r.row.connectionId === undefined
      ? {}
      : { connectionId: r.idField("connectionId", connectionId) }),
  };
  const status = r.oneOf("status", ["active", "deprecated", "retired"]);
  if (status !== "retired") return { ...base, status };
  if (r.row.replacedBy === undefined) return { ...base, status };
  return { ...base, status, replacedBy: r.idField("replacedBy", aliasId) };
}

export function parseConnection(item: unknown, key: string): Connection {
  const r = reader("connections", key, item);
  return {
    id: r.idField("id", connectionId),
    name: r.string("name"),
    provider: r.oneOf("provider", ["anthropic", "openai"]),
    baseUrl: r.string("baseUrl"),
    keyHint: r.string("keyHint"),
    createdAt: r.string("createdAt"),
  };
}

export function parseKey(item: unknown, key: string): ApiKeyRecord {
  const r = reader("keys", key, item);
  const record = {
    hash: r.idField("hash", keyHash),
    callerId: r.idField("callerId", callerId),
    prefix: r.string("prefix"),
    createdAt: r.string("createdAt"),
  };
  if (r.row.revokedAt === undefined) return record;
  return { ...record, revokedAt: r.string("revokedAt") };
}

export function parseUsage(item: unknown, key: string): Usage {
  const r = reader("usage", key, item);
  return { input: r.count("input"), output: r.count("output") };
}
