import { PutCommand } from "@aws-sdk/lib-dynamodb";
import {
  type ApiKeyRecord,
  type App,
  aliasId,
  type Connection,
  callerId,
  connectionId,
  emptyUsage,
  type GatewayStore,
  keyHash,
  type ModelAlias,
  type Person,
  periodKeyFromString,
} from "@gateway/core";
import { describe, expect, it } from "vitest";
import { endpoint, useFreshTables } from "../testing/fixture.js";
import { RowParseError } from "./parse.js";

if (endpoint === null) {
  console.warn("[storage] skipped: docker is not available");
}

const hash = (digit: string) => keyHash(digit.repeat(64));

const person: Person = {
  id: callerId("alice"),
  kind: "person",
  name: "Alice",
  cognitoSub: "sub-123",
  grants: [aliasId("claude-standard")],
  limit: { tokens: 1000, period: "day" },
  status: "active",
};

const app: App = {
  id: callerId("billing-bot"),
  kind: "app",
  name: "Billing bot",
  ownerId: callerId("alice"),
  grants: [],
  limit: null,
  status: "suspended",
};

describe.skipIf(endpoint === null)("dynamo store", () => {
  const fixture = useFreshTables();

  it("satisfies GatewayStore", () => {
    const store: GatewayStore = fixture.store;
    expect(store).toBe(fixture.store);
  });

  it("roundtrips a person", async () => {
    await fixture.store.putCaller(person);
    expect(await fixture.store.getCaller(person.id)).toEqual(person);
  });

  it("roundtrips an app with a null limit", async () => {
    await fixture.store.putCaller(app);
    const got = await fixture.store.getCaller(app.id);
    expect(got).toEqual(app);
    expect(got?.limit).toBeNull();
  });

  it("roundtrips an active alias", async () => {
    const alias: ModelAlias = {
      id: aliasId("claude-standard"),
      provider: "anthropic",
      upstreamModel: "claude-sonnet-5-5",
      status: "deprecated",
    };
    await fixture.store.putAlias(alias);
    expect(await fixture.store.getAlias("claude-standard")).toEqual(alias);
  });

  it("roundtrips a retired alias with replacedBy", async () => {
    const alias: ModelAlias = {
      id: aliasId("old-with"),
      provider: "openai",
      upstreamModel: "gpt-x",
      status: "retired",
      replacedBy: aliasId("new"),
    };
    await fixture.store.putAlias(alias);
    expect(await fixture.store.getAlias("old-with")).toEqual(alias);
  });

  it("roundtrips a retired alias without replacedBy", async () => {
    const alias: ModelAlias = {
      id: aliasId("old-without"),
      provider: "openai",
      upstreamModel: "gpt-x",
      status: "retired",
    };
    await fixture.store.putAlias(alias);
    const got = await fixture.store.getAlias("old-without");
    expect(got).toEqual(alias);
    expect(got && "replacedBy" in got).toBe(false);
  });

  it("roundtrips a key, revoked or not", async () => {
    const live: ApiKeyRecord = {
      hash: hash("a"),
      callerId: person.id,
      prefix: "gw_abc",
      createdAt: "2026-12-22T00:00:00.000Z",
    };
    const revoked: ApiKeyRecord = {
      ...live,
      hash: hash("b"),
      revokedAt: "2026-12-23T00:00:00.000Z",
    };
    await fixture.store.putKey(live);
    await fixture.store.putKey(revoked);
    const gotLive = await fixture.store.getKey(live.hash);
    expect(gotLive).toEqual(live);
    expect(gotLive && "revokedAt" in gotLive).toBe(false);
    expect(await fixture.store.getKey(revoked.hash)).toEqual(revoked);
  });

  it("returns undefined for missing rows and invalid alias ids", async () => {
    expect(await fixture.store.getCaller(callerId("nobody"))).toBeUndefined();
    expect(await fixture.store.getKey(hash("c"))).toBeUndefined();
    expect(await fixture.store.getAlias("missing")).toBeUndefined();
    expect(await fixture.store.getAlias("not valid!")).toBeUndefined();
  });

  it("keeps connections, and aliases that point at one", async () => {
    const connection: Connection = {
      id: connectionId("work-1"),
      name: "Work",
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      keyHint: "wxyz",
      createdAt: "2026-12-22T10:00:00.000Z",
    };
    const alias: ModelAlias = {
      id: aliasId("keyed"),
      provider: "openai",
      upstreamModel: "up",
      connectionId: connection.id,
      status: "active",
    };

    await fixture.store.putConnection(connection);
    await fixture.store.putAlias(alias);

    expect(await fixture.store.getConnection(connection.id)).toEqual(
      connection,
    );
    expect(await fixture.store.listConnections()).toEqual([connection]);
    expect(await fixture.store.getAlias("keyed")).toEqual(alias);

    await fixture.store.deleteConnection(connection.id);
    await fixture.store.deleteConnection(connection.id);
    expect(await fixture.store.getConnection(connection.id)).toBeUndefined();
  });

  it("returns empty usage for a missing counter", async () => {
    const usage = await fixture.store.getUsage(
      callerId("fresh"),
      periodKeyFromString("2026-12"),
    );
    expect(usage).toEqual(emptyUsage);
  });

  it("sums addUsage calls", async () => {
    const id = callerId("summer");
    const period = periodKeyFromString("2026-12-22");
    await fixture.store.addUsage(id, period, { input: 3, output: 5 });
    await fixture.store.addUsage(id, period, { input: 10, output: 20 });
    expect(await fixture.store.getUsage(id, period)).toEqual({
      input: 13,
      output: 25,
    });
    expect(
      await fixture.store.getUsage(id, periodKeyFromString("2026-12")),
    ).toEqual(emptyUsage);
  });

  describe("malformed rows", () => {
    const putRaw = (table: string, item: Record<string, unknown>) =>
      fixture.raw.send(new PutCommand({ TableName: table, Item: item }));

    it("throws a named error for a bad caller kind", async () => {
      await putRaw(fixture.names.callers, {
        ...person,
        id: "bad-kind",
        kind: "robot",
      });
      const error = await fixture.store
        .getCaller(callerId("bad-kind"))
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RowParseError);
      expect(error).toMatchObject({ table: "callers", key: "bad-kind" });
    });

    it("throws for a person missing cognitoSub", async () => {
      const { cognitoSub: _omitted, ...rest } = person;
      await putRaw(fixture.names.callers, { ...rest, id: "no-sub" });
      await expect(fixture.store.getCaller(callerId("no-sub"))).rejects.toThrow(
        /malformed callers row no-sub: cognitoSub/,
      );
    });

    it("throws for a bad alias status", async () => {
      await putRaw(fixture.names.models, {
        id: "bad-alias",
        provider: "openai",
        upstreamModel: "x",
        status: "gone",
      });
      await expect(fixture.store.getAlias("bad-alias")).rejects.toBeInstanceOf(
        RowParseError,
      );
    });

    it("throws for a key with a bad callerId", async () => {
      await putRaw(fixture.names.keys, {
        hash: hash("d"),
        callerId: "!!",
        prefix: "p",
        createdAt: "t",
      });
      await expect(fixture.store.getKey(hash("d"))).rejects.toThrow(
        /malformed keys row/,
      );
    });

    it("throws for a usage row with a missing counter", async () => {
      await putRaw(fixture.names.usage, {
        callerId: "half",
        periodKey: "2026-12",
        input: 1,
      });
      await expect(
        fixture.store.getUsage(
          callerId("half"),
          periodKeyFromString("2026-12"),
        ),
      ).rejects.toThrow(/malformed usage row half\/2026-12: output/);
    });
  });
});
