import {
  type ApiKeyRecord,
  type Caller,
  emptyUsage,
  type ModelAlias,
  type Usage,
} from "@gateway/core";
import { createAdminApp } from "./app.js";
import type { AdminApiStore, PoolUser } from "./store.js";

export const NOW = new Date("2026-12-22T10:00:00Z");

export function createMemoryAdminStore() {
  const callers = new Map<string, Caller>();
  const keys = new Map<string, ApiKeyRecord>();
  const aliases = new Map<string, ModelAlias>();
  const usage = new Map<string, Usage>();
  const store: AdminApiStore = {
    getCaller: async (id) => callers.get(id),
    getAlias: async (id) => aliases.get(id),
    getUsage: async (id, period) => usage.get(`${id}|${period}`) ?? emptyUsage,
    putCaller: async (caller) => void callers.set(caller.id, caller),
    putKey: async (key) => void keys.set(key.hash, key),
    putAlias: async (alias) => void aliases.set(alias.id, alias),
    listCallers: async () => [...callers.values()],
    listAliases: async () => [...aliases.values()],
    listKeys: async (id) => [...keys.values()].filter((k) => k.callerId === id),
    revokeKey: async (hash, at) => {
      const key = keys.get(hash);
      if (key === undefined) throw new Error("no such key");
      keys.set(hash, { revokedAt: at.toISOString(), ...key });
    },
  };
  return { store, callers, keys, aliases, usage };
}

/** What API Gateway hands the function after it has verified a token. */
export function claims(groups: unknown, sub?: string) {
  return {
    event: {
      requestContext: {
        authorizer: { jwt: { claims: { "cognito:groups": groups, sub } } },
      },
    },
  };
}

export function createAdminHarness() {
  const db = createMemoryAdminStore();
  const users: PoolUser[] = [];
  const app = createAdminApp({
    store: db.store,
    listUsers: async () => [...users],
    now: () => NOW,
  });

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    env: object = claims("[admins]"),
  ) => {
    const response = await app.request(
      path,
      {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { "content-type": "application/json" },
              body: typeof body === "string" ? body : JSON.stringify(body),
            }),
      },
      env,
    );
    return {
      status: response.status,
      body: (await response.json()) as unknown,
    };
  };

  return { ...db, users, app, call };
}
