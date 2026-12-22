import { describe, expect, it } from "vitest";
import { aliasId, callerId } from "./ids.js";
import {
  MAX_APPS_PER_PERSON,
  newOwnedApp,
  type SelfAppInput,
} from "./self-service.js";
import type { ModelAlias, Person } from "./types.js";

const held = aliasId("held");
const old = aliasId("old");
const gone = aliasId("gone");
const other = aliasId("other");

const owner: Person = {
  kind: "person",
  id: callerId("ann"),
  name: "Ann",
  cognitoSub: "sub-ann",
  grants: [held, old, gone],
  limit: { tokens: 500, period: "day" },
  status: "active",
};

const alias = (id: typeof held, status: ModelAlias["status"]): ModelAlias => ({
  id,
  provider: "anthropic",
  upstreamModel: "up",
  status,
});

const input: SelfAppInput = {
  id: callerId("bot-1"),
  name: "Bot",
  grants: [held],
  ownedApps: 0,
  aliases: [
    alias(held, "active"),
    alias(old, "deprecated"),
    alias(gone, "retired"),
    alias(other, "active"),
  ],
};

describe("newOwnedApp", () => {
  it("makes an active app owned by the person, with their limit", () => {
    expect(newOwnedApp(owner, input)).toEqual({
      ok: true,
      value: {
        kind: "app",
        id: "bot-1",
        name: "Bot",
        ownerId: "ann",
        grants: ["held"],
        limit: { tokens: 500, period: "day" },
        status: "active",
      },
    });
  });

  it("has no limit when its owner has none", () => {
    const result = newOwnedApp({ ...owner, limit: null }, input);

    expect(result).toMatchObject({ ok: true, value: { limit: null } });
  });

  it("allows a deprecated grant", () => {
    expect(newOwnedApp(owner, { ...input, grants: [old] })).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ["a grant the owner lacks", { grants: [held, other] }, "grant_not_held"],
    ["a retired grant", { grants: [gone] }, "grant_retired"],
    ["one app too many", { ownedApps: MAX_APPS_PER_PERSON }, "too_many_apps"],
  ])("refuses %s", (_name, change, error) => {
    expect(newOwnedApp(owner, { ...input, ...change })).toEqual({
      ok: false,
      error,
    });
  });

  it("allows the last app under the cap", () => {
    const result = newOwnedApp(owner, {
      ...input,
      ownedApps: MAX_APPS_PER_PERSON - 1,
    });

    expect(result.ok).toBe(true);
  });

  it("refuses a suspended owner", () => {
    expect(newOwnedApp({ ...owner, status: "suspended" }, input)).toEqual({
      ok: false,
      error: "owner_suspended",
    });
  });
});
