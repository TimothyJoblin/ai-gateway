// A caller's keys, for whoever has already been allowed to reach the caller.
import { type ApiKeyRecord, type Caller, generateApiKey } from "@gateway/core";
import type { Context } from "hono";
import { notFound } from "./errors.js";
import type { CreatedKeyResponse, KeysResponse, KeyView } from "./responses.js";
import type { AdminDeps } from "./store.js";

function keyView({ prefix, createdAt, revokedAt }: ApiKeyRecord): KeyView {
  return {
    prefix,
    createdAt,
    ...(revokedAt === undefined ? {} : { revokedAt }),
  };
}

export async function listKeys(
  c: Context,
  { store }: AdminDeps,
  caller: Caller,
) {
  const keys = await store.listKeys(caller.id);
  keys.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return c.json({ keys: keys.map(keyView) } satisfies KeysResponse);
}

export async function createKey(
  c: Context,
  { store, now }: AdminDeps,
  caller: Caller,
) {
  const { raw, hash, prefix } = generateApiKey();
  await store.putKey({
    hash,
    callerId: caller.id,
    prefix,
    createdAt: now().toISOString(),
  });
  // The only time the key leaves the function.
  c.header("cache-control", "no-store");
  return c.json({ key: raw, prefix } satisfies CreatedKeyResponse, 201);
}

/** Looks only among this caller's keys, so a prefix cannot reach another's. */
export async function revokeKey(
  c: Context,
  { store, now }: AdminDeps,
  caller: Caller,
  prefix: string,
) {
  const matches = (await store.listKeys(caller.id)).filter(
    (key) => key.prefix === prefix,
  );
  const [first] = matches;
  if (first === undefined) throw notFound("Key");
  const at = now();
  for (const key of matches) await store.revokeKey(key.hash, at);
  return c.json(
    keyView({ ...first, revokedAt: first.revokedAt ?? at.toISOString() }),
  );
}
