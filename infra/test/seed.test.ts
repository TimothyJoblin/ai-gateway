import {
  type ApiKeyRecord,
  authorize,
  type Caller,
  emptyUsage,
  hashApiKey,
  type ModelAlias,
} from "@gateway/core";
import type { AdminWrites } from "@gateway/storage";
import { describe, expect, it } from "vitest";
import { seedGateway } from "../lib/seed.js";

function tables() {
  const callers = new Map<string, Caller>();
  const keys = new Map<string, ApiKeyRecord>();
  const aliases = new Map<string, ModelAlias>();
  const writes: AdminWrites = {
    putCaller: async (caller) => void callers.set(caller.id, caller),
    putKey: async (key) => void keys.set(key.hash, key),
    putAlias: async (alias) => void aliases.set(alias.id, alias),
    deleteAlias: async (id) => void aliases.delete(id),
  };
  return { callers, keys, aliases, writes };
}

describe.each(["anthropic", "openai"] as const)("seed %s", (provider) => {
  const now = new Date("2026-12-22T10:00:00Z");

  it("prints a key whose caller may use the seeded alias", async () => {
    const db = tables();
    const { rawKey, alias } = await seedGateway(db.writes, { provider, now });

    const key = db.keys.get(hashApiKey(rawKey));
    const caller = db.callers.get(key?.callerId ?? "");
    if (caller === undefined) throw new Error("key has no caller");
    const decision = authorize({
      caller,
      alias: db.aliases.get(alias),
      requestedModel: alias,
      endpoint: provider,
      usage: emptyUsage,
      now,
    });
    expect(decision.ok).toBe(true);
    expect(JSON.stringify([...db.keys.values()])).not.toContain(rawKey);
  });

  it("converges on rerun apart from the new key", async () => {
    const db = tables();
    const first = await seedGateway(db.writes, { provider, now });
    const second = await seedGateway(db.writes, { provider, now });

    expect(second.rawKey).not.toBe(first.rawKey);
    expect(db.callers.size).toBe(1);
    expect(db.aliases.size).toBe(1);
    expect(db.keys.size).toBe(2);
  });
});
