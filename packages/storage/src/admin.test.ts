import {
  type ApiKeyRecord,
  aliasId,
  type Caller,
  callerId,
  hashApiKey,
  type ModelAlias,
} from "@gateway/core";
import { describe, expect, it } from "vitest";
import { endpoint, useFreshTables } from "../testing/fixture.js";

const fixture = useFreshTables();

const app = (id: string, name = id): Caller => ({
  kind: "app",
  id: callerId(id),
  name,
  ownerId: callerId("owner"),
  grants: [],
  limit: null,
  status: "active",
});

const key = (raw: string, owner: string): ApiKeyRecord => ({
  hash: hashApiKey(raw),
  callerId: callerId(owner),
  prefix: raw,
  createdAt: "2026-12-22T10:00:00.000Z",
});

describe.skipIf(endpoint === null)("admin reads", () => {
  it("lists callers past one scan page", async () => {
    // 40 rows of 40 KB is over the 1 MB a single scan returns.
    const name = "x".repeat(40_000);
    const ids = Array.from({ length: 40 }, (_, i) => `bulk-${i}`);
    for (const id of ids) await fixture.store.putCaller(app(id, name));

    const listed = await fixture.store.listCallers();

    expect(listed.map((c) => c.id).sort()).toEqual([...ids].sort());
  });

  it("lists aliases until they are deleted", async () => {
    const alias: ModelAlias = {
      id: aliasId("claude-standard"),
      provider: "anthropic",
      upstreamModel: "up",
      status: "active",
    };
    await fixture.store.putAlias(alias);

    expect(await fixture.store.listAliases()).toEqual([alias]);

    await fixture.store.deleteAlias(alias.id);
    await fixture.store.deleteAlias(alias.id);

    expect(await fixture.store.listAliases()).toEqual([]);
  });

  it("lists only the caller's keys", async () => {
    await fixture.store.putKey(key("gw_one", "one"));
    await fixture.store.putKey(key("gw_two", "two"));

    expect(await fixture.store.listKeys(callerId("one"))).toEqual([
      key("gw_one", "one"),
    ]);
  });

  it("revokes once and keeps the first time", async () => {
    const record = key("gw_revoke", "three");
    await fixture.store.putKey(record);

    await fixture.store.revokeKey(
      record.hash,
      new Date("2026-12-22T11:00:00Z"),
    );
    await fixture.store.revokeKey(
      record.hash,
      new Date("2026-12-23T11:00:00Z"),
    );

    expect(await fixture.store.getKey(record.hash)).toEqual({
      ...record,
      revokedAt: "2026-12-22T11:00:00.000Z",
    });
  });

  it("does not create a row when revoking a missing key", async () => {
    const hash = hashApiKey("gw_missing");

    await expect(fixture.store.revokeKey(hash, new Date())).rejects.toThrow();
    expect(await fixture.store.getKey(hash)).toBeUndefined();
  });
});
