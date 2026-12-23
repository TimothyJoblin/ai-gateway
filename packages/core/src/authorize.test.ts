import { describe, expect, test } from "vitest";
import {
  type ApiKeyRecord,
  aliasId,
  authorize,
  type Caller,
  callerId,
  checkKey,
  connectionId,
  hashApiKey,
  type ModelAlias,
  type Provider,
  periodKeyFromString,
  type Usage,
  usagePeriodKey,
} from "./index.js";

const now = new Date("2026-12-22T10:00:00Z");
const std = aliasId("claude-standard");

const person: Caller = {
  kind: "person",
  id: callerId("p1"),
  name: "Ada",
  cognitoSub: "sub-1",
  grants: [std],
  limit: { tokens: 1000, period: "day" },
  status: "active",
};

const active: ModelAlias = {
  id: std,
  provider: "anthropic",
  upstreamModel: "claude-sonnet-5-5",
  status: "active",
};

type Overrides = {
  caller?: Caller;
  alias?: ModelAlias | undefined;
  requestedModel?: string;
  endpoint?: Provider;
  usage?: Usage;
};

function run(o: Overrides = {}) {
  return authorize({
    caller: o.caller ?? person,
    alias: "alias" in o ? o.alias : active,
    requestedModel: o.requestedModel ?? "claude-standard",
    endpoint: o.endpoint ?? "anthropic",
    usage: o.usage ?? { input: 0, output: 0 },
    now,
  });
}

const suspended: Caller = { ...person, status: "suspended" };
const retired: ModelAlias = {
  ...active,
  status: "retired",
  replacedBy: aliasId("claude-next"),
};

describe("authorize denials", () => {
  test.each<[string, Overrides, object]>([
    ["suspended", { caller: suspended }, { reason: "suspended" }],
    ["unknown_model", { alias: undefined }, { reason: "unknown_model" }],
    [
      "unknown_model when the alias is not the requested model",
      { requestedModel: "other" },
      { reason: "unknown_model" },
    ],
    ["wrong_endpoint", { endpoint: "openai" }, { reason: "wrong_endpoint" }],
    [
      "retired with replacedBy",
      { alias: retired },
      { reason: "retired", replacedBy: "claude-next" },
    ],
    ["no_grant", { caller: { ...person, grants: [] } }, { reason: "no_grant" }],
    [
      "over_limit with resetAt",
      { usage: { input: 600, output: 400 } },
      { reason: "over_limit", resetAt: new Date("2026-12-23T00:00:00Z") },
    ],
  ])("%s", (_name, overrides, expected) => {
    expect(run(overrides)).toEqual({ ok: false, ...expected });
  });

  test("a suspended caller asking for a retired alias gets suspended", () => {
    expect(run({ caller: suspended, alias: retired })).toEqual({
      ok: false,
      reason: "suspended",
    });
  });

  test("a retired alias without replacedBy omits it", () => {
    const { replacedBy: _omit, ...bare } = retired;
    expect(run({ alias: { ...bare, status: "retired" } })).toEqual({
      ok: false,
      reason: "retired",
    });
  });

  test("order: unknown_model, wrong_endpoint, retired, no_grant, over_limit", () => {
    const noGrant = { ...person, grants: [] };
    const over = { input: 5000, output: 0 };
    expect(
      run({ caller: noGrant, alias: undefined, usage: over }),
    ).toMatchObject({
      reason: "unknown_model",
    });
    expect(
      run({ caller: noGrant, alias: retired, endpoint: "openai", usage: over }),
    ).toMatchObject({ reason: "wrong_endpoint" });
    expect(run({ caller: noGrant, alias: retired, usage: over })).toMatchObject(
      {
        reason: "retired",
      },
    );
    expect(run({ caller: noGrant, usage: over })).toMatchObject({
      reason: "no_grant",
    });
  });
});

describe("authorize allowed path", () => {
  test("allows an active alias", () => {
    expect(run()).toEqual({
      ok: true,
      provider: "anthropic",
      upstreamModel: "claude-sonnet-5-5",
      periodKey: periodKeyFromString("2026-12-22"),
      deprecated: false,
    });
  });

  test("names the connection of an alias that has one", () => {
    const alias = { ...active, connectionId: connectionId("work") };

    expect(run({ alias })).toMatchObject({ ok: true, connectionId: "work" });
  });

  test("allows a deprecated alias and flags it", () => {
    expect(run({ alias: { ...active, status: "deprecated" } })).toMatchObject({
      ok: true,
      deprecated: true,
    });
  });

  test("one token under the limit is allowed", () => {
    expect(run({ usage: { input: 600, output: 399 } }).ok).toBe(true);
  });

  test("usage exactly at the limit is denied", () => {
    expect(run({ usage: { input: 600, output: 400 } }).ok).toBe(false);
  });

  test("a null limit is never over_limit and uses the month key", () => {
    const decision = run({
      caller: { ...person, limit: null },
      usage: { input: 10 ** 12, output: 10 ** 12 },
    });
    expect(decision).toMatchObject({
      ok: true,
      periodKey: periodKeyFromString("2026-12"),
    });
  });

  test("an app caller is authorized the same way", () => {
    const app: Caller = {
      kind: "app",
      id: callerId("a1"),
      name: "bot",
      ownerId: callerId("p1"),
      grants: [std],
      limit: { tokens: 10, period: "month" },
      status: "active",
    };
    expect(run({ caller: app })).toMatchObject({
      ok: true,
      periodKey: periodKeyFromString("2026-12"),
    });
  });
});

describe("checkKey", () => {
  const record: ApiKeyRecord = {
    hash: hashApiKey("gw_x"),
    callerId: callerId("p1"),
    prefix: "gw_x",
    createdAt: "2026-12-01T00:00:00Z",
  };

  test("an undefined record is bad_key", () => {
    expect(checkKey(undefined)).toEqual({ ok: false, error: "bad_key" });
  });

  test("a revoked record is revoked_key", () => {
    expect(checkKey({ ...record, revokedAt: "2026-12-02T00:00:00Z" })).toEqual({
      ok: false,
      error: "revoked_key",
    });
  });

  test("a valid record returns its caller id", () => {
    expect(checkKey(record)).toEqual({ ok: true, value: callerId("p1") });
  });
});

describe("usagePeriodKey", () => {
  test("a daily limit uses the day key", () => {
    expect(usagePeriodKey(person, now)).toBe("2026-12-22");
  });
  test("a monthly limit uses the month key", () => {
    const monthly: Caller = {
      ...person,
      limit: { tokens: 1, period: "month" },
    };
    expect(usagePeriodKey(monthly, now)).toBe("2026-12");
  });
  test("an unlimited caller records under the month key", () => {
    expect(usagePeriodKey({ ...person, limit: null }, now)).toBe("2026-12");
  });
  test("authorize returns the same key the store was read with", () => {
    const decision = run();
    expect(decision.ok && decision.periodKey).toBe(usagePeriodKey(person, now));
  });
});
