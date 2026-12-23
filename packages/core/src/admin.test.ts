import { describe, expect, it } from "vitest";
import {
  type AliasChange,
  moveGrants,
  newCallerId,
  type TransitionError,
  transitionAlias,
} from "./admin.js";
import { aliasId, callerId, connectionId } from "./ids.js";
import type { Caller, Connection, ModelAlias } from "./types.js";

const claude = aliasId("claude-a");
const claudeB = aliasId("claude-b");
const claudeGone = aliasId("claude-gone");
const gpt = aliasId("gpt-a");

const active = {
  id: claude,
  provider: "anthropic",
  upstreamModel: "up-a",
  status: "active",
} as const;
const deprecated = { ...active, status: "deprecated" } as const;
const retired = {
  ...active,
  status: "retired",
  replacedBy: claudeB,
} as const;

const aliases: ModelAlias[] = [
  active,
  { ...active, id: claudeB },
  { ...active, id: claudeGone, status: "retired" },
  { ...active, id: gpt, provider: "openai" },
];

const repoint: AliasChange = { type: "repoint", upstreamModel: "up-new" };
const deprecate: AliasChange = { type: "deprecate" };
const retire = (replacedBy = claudeB): AliasChange => ({
  type: "retire",
  replacedBy,
});

describe("transitionAlias", () => {
  it.each<[string, ModelAlias, AliasChange, ModelAlias]>([
    [
      "repoints active",
      active,
      repoint,
      { ...active, upstreamModel: "up-new" },
    ],
    [
      "repoints deprecated",
      deprecated,
      repoint,
      { ...deprecated, upstreamModel: "up-new" },
    ],
    ["deprecates", active, deprecate, deprecated],
    ["repeats a deprecate", deprecated, deprecate, deprecated],
    ["retires", deprecated, retire(), retired],
    ["repeats a retire", retired, retire(), retired],
  ])("%s", (_name, alias, change, expected) => {
    expect(transitionAlias(alias, change, aliases)).toEqual({
      ok: true,
      value: expected,
    });
  });

  it.each<[string, ModelAlias, AliasChange, TransitionError]>([
    ["repoint retired", retired, repoint, "already_retired"],
    ["deprecate retired", retired, deprecate, "already_retired"],
    ["re-replace retired", retired, retire(claude), "already_retired"],
    ["skip deprecation", active, retire(), "not_deprecated"],
    ["replace with itself", deprecated, retire(claude), "self_replacement"],
    [
      "replace with a missing alias",
      deprecated,
      retire(aliasId("nope")),
      "unknown_replacement",
    ],
    [
      "replace with a retired alias",
      deprecated,
      retire(claudeGone),
      "retired_replacement",
    ],
    ["replace across providers", deprecated, retire(gpt), "provider_mismatch"],
  ])("refuses to %s", (_name, alias, change, error) => {
    expect(transitionAlias(alias, change, aliases)).toEqual({
      ok: false,
      error,
    });
  });
});

describe("moveGrants", () => {
  const caller = (id: string, grants: Caller["grants"]): Caller => ({
    kind: "app",
    id: callerId(id),
    name: id,
    ownerId: callerId("owner"),
    grants,
    limit: null,
    status: "active",
  });

  it("swaps the grant without duplicating it and skips other callers", () => {
    const result = moveGrants(
      [
        caller("one", [claude, gpt]),
        caller("both", [claude, claudeB]),
        caller("other", [gpt]),
      ],
      claude,
      claudeB,
      aliases,
    );
    expect(result).toEqual({
      ok: true,
      value: [caller("one", [claudeB, gpt]), caller("both", [claudeB])],
    });
  });

  it("moves callers off a retired alias", () => {
    const result = moveGrants(
      [caller("one", [claudeGone])],
      claudeGone,
      claude,
      aliases,
    );
    expect(result).toEqual({ ok: true, value: [caller("one", [claude])] });
  });

  it.each([
    [aliasId("nope"), claude, "unknown_from"],
    [claude, aliasId("nope"), "unknown_to"],
    [claude, claude, "same_alias"],
    [claude, claudeGone, "retired_target"],
    [claude, gpt, "provider_mismatch"],
  ])("refuses %s to %s", (from, to, error) => {
    expect(moveGrants([], from, to, aliases)).toEqual({ ok: false, error });
  });
});

describe("newCallerId", () => {
  it.each([
    ["Billing Bot", "billing-bot-x"],
    ["  Zoë's app!  ", "zoe-s-app-x"],
    ["日本", "caller-x"],
    ["a".repeat(200), `${"a".repeat(40)}-x`],
  ])("slugs %j", (name, expected) => {
    expect(newCallerId(name, "x")).toBe(expected);
  });

  it("differs between calls for the same name", () => {
    expect(newCallerId("bot")).not.toBe(newCallerId("bot"));
  });
});

describe("repointing an alias's key", () => {
  const work: Connection = {
    id: connectionId("work"),
    name: "Work",
    provider: "anthropic",
    baseUrl: "https://api.anthropic.com",
    keyHint: "wxyz",
    createdAt: "2026-12-22T10:00:00.000Z",
  };
  const keyed = { ...active, connectionId: connectionId("old") };
  const to = (connection?: Connection | null) =>
    transitionAlias(
      keyed,
      {
        type: "repoint",
        upstreamModel: "up-new",
        ...(connection === undefined ? {} : { connection }),
      },
      aliases,
    );

  it("keeps the key when none is named", () => {
    expect(to()).toEqual({
      ok: true,
      value: { ...keyed, upstreamModel: "up-new" },
    });
  });

  it("takes the named connection", () => {
    expect(to(work)).toEqual({
      ok: true,
      value: { ...active, upstreamModel: "up-new", connectionId: work.id },
    });
  });

  it("goes back to the deploy-time key on null", () => {
    expect(to(null)).toEqual({
      ok: true,
      value: { ...active, upstreamModel: "up-new" },
    });
  });

  it("refuses a connection for the other API", () => {
    expect(to({ ...work, provider: "openai" })).toEqual({
      ok: false,
      error: "provider_mismatch",
    });
  });
});
