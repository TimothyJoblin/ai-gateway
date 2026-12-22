import {
  aliasId,
  type Caller,
  callerId,
  hashApiKey,
  MAX_APPS_PER_PERSON,
  type Person,
  periodKeyFromString,
} from "@gateway/core";
import { beforeEach, describe, expect, it } from "vitest";
import { findOwned } from "./me.js";
import { claims, createAdminHarness } from "./testing.js";

const claude = aliasId("claude-a");
const old = aliasId("claude-old");
const gone = aliasId("claude-gone");
const gpt = aliasId("gpt-a");

const ann: Person = {
  kind: "person",
  id: callerId("ann"),
  name: "Ann",
  cognitoSub: "sub-ann",
  grants: [claude, old, gone],
  limit: { tokens: 1000, period: "day" },
  status: "active",
};
const ben: Person = {
  ...ann,
  id: callerId("ben"),
  name: "Ben",
  cognitoSub: "sub-ben",
  grants: [gpt],
  limit: null,
};
const annBot: Caller = {
  kind: "app",
  id: callerId("ann-bot"),
  name: "Ann bot",
  ownerId: ann.id,
  grants: [claude],
  limit: null,
  status: "active",
};
const benBot: Caller = {
  ...annBot,
  id: callerId("ben-bot"),
  name: "Ben bot",
  ownerId: ben.id,
};

// What an ID token carries for a member of staff: no groups claim at all.
const asAnn = claims(undefined, "sub-ann");

let api: ReturnType<typeof createAdminHarness>;
const call = (method: string, path: string, body?: unknown, env = asAnn) =>
  api.call(method, path, body, env);

const keyOf = async (caller: Caller, raw: string) => {
  await api.store.putKey({
    hash: hashApiKey(raw),
    callerId: caller.id,
    prefix: raw,
    createdAt: "2026-12-01T00:00:00.000Z",
  });
};

beforeEach(async () => {
  api = createAdminHarness();
  for (const caller of [ann, ben, annBot, benBot]) {
    await api.store.putCaller(caller);
  }
  for (const [id, provider] of [
    [claude, "anthropic"],
    [gpt, "openai"],
  ] as const) {
    await api.store.putAlias({
      id,
      provider,
      upstreamModel: `up-${id}`,
      status: "active",
    });
  }
  await api.store.putAlias({
    id: old,
    provider: "anthropic",
    upstreamModel: "up-old",
    status: "deprecated",
  });
  await api.store.putAlias({
    id: gone,
    provider: "anthropic",
    upstreamModel: "up-gone",
    status: "retired",
    replacedBy: claude,
  });
  await keyOf(ann, "gw_ann");
  await keyOf(annBot, "gw_annbot");
  await keyOf(ben, "gw_ben");
  await keyOf(benBot, "gw_benbot");
});

const revoked = (raw: string) => api.keys.get(hashApiKey(raw))?.revokedAt;

describe("findOwned", () => {
  const everyone = [ann, ben, annBot, benBot];

  it.each([
    ["herself", "ann", "ann"],
    ["her app", "ann-bot", "ann-bot"],
    ["another person", "ben", undefined],
    ["another person's app", "ben-bot", undefined],
    ["nobody", "no-such", undefined],
  ])("answers for %s", (_name, target, found) => {
    expect(findOwned(ann, everyone, target)?.id).toBe(found);
  });
});

describe("GET /me", () => {
  it("shows the signed-in person, their models and their usage", async () => {
    api.usage.set(`ann|${periodKeyFromString("2026-12-22")}`, {
      input: 30,
      output: 12,
    });

    const { status, body } = await call("GET", "/me");

    expect(status).toBe(200);
    expect(body).toEqual({
      person: { id: "ann", name: "Ann", status: "active" },
      grants: [
        { id: claude, provider: "anthropic", status: "active" },
        { id: old, provider: "anthropic", status: "deprecated" },
        {
          id: gone,
          provider: "anthropic",
          status: "retired",
          replacedBy: claude,
        },
      ],
      usage: {
        periodKey: "2026-12-22",
        input: 30,
        output: 12,
        limit: { tokens: 1000, period: "day" },
        resetAt: "2026-12-23T00:00:00.000Z",
      },
    });
  });

  it("works for an admin, about themselves", async () => {
    const { body } = await call(
      "GET",
      "/me",
      undefined,
      claims("[admins]", "sub-ben"),
    );

    expect(body).toMatchObject({ person: { id: "ben" } });
  });

  it.each(["/me", "/me/keys", "/me/apps", "/me/apps/ann-bot/keys"])(
    "tells a user with no caller their id on %s",
    async (path) => {
      const { status, body } = await call(
        "GET",
        path,
        undefined,
        claims(undefined, "sub-new"),
      );

      expect(status).toBe(403);
      expect(body).toMatchObject({
        error: { code: "no_caller" },
        sub: "sub-new",
      });
    },
  );

  it("does not take an app for the person", async () => {
    const { status } = await call(
      "GET",
      "/me",
      undefined,
      claims(undefined, "ann-bot"),
    );

    expect(status).toBe(403);
  });

  it("refuses a token with no user id", async () => {
    const { status, body } = await call(
      "GET",
      "/me",
      undefined,
      claims("[admins]"),
    );

    expect(status).toBe(403);
    expect(body).toMatchObject({ error: { code: "forbidden" } });
  });
});

describe("other callers", () => {
  it.each(["ben", "ben-bot", "ann", "no-such"])(
    "are not found as my app %s",
    async (id) => {
      const before = [...api.keys.values()];

      for (const [method, path] of [
        ["GET", `/me/apps/${id}/keys`],
        ["POST", `/me/apps/${id}/keys`],
        ["DELETE", `/me/apps/${id}/keys/gw_ben`],
        ["DELETE", `/me/apps/${id}/keys/gw_benbot`],
      ] as const) {
        const { status, body } = await call(method, path);

        expect(status).toBe(404);
        expect(body).toMatchObject({ error: { code: "not_found" } });
      }
      expect([...api.keys.values()]).toEqual(before);
    },
  );

  it.each(["gw_ben", "gw_benbot", "gw_annbot"])(
    "keep the key %s from being revoked as mine",
    async (prefix) => {
      const { status } = await call("DELETE", `/me/keys/${prefix}`);

      expect(status).toBe(404);
      expect(revoked(prefix)).toBeUndefined();
    },
  );

  it("keep another app's key from being revoked through my app", async () => {
    const { status } = await call("DELETE", "/me/apps/ann-bot/keys/gw_benbot");

    expect(status).toBe(404);
    expect(revoked("gw_benbot")).toBeUndefined();
  });

  it("are not listed", async () => {
    const apps = await call("GET", "/me/apps");
    const keys = await call("GET", "/me/keys");

    expect(apps.body).toMatchObject({ apps: [{ id: "ann-bot" }] });
    expect((apps.body as { apps: unknown[] }).apps).toHaveLength(1);
    expect(keys.body).toEqual({
      keys: [{ prefix: "gw_ann", createdAt: "2026-12-01T00:00:00.000Z" }],
    });
  });

  it.each([
    ["GET", "/callers"],
    ["GET", "/callers/ann/keys"],
    ["PATCH", "/callers/ann"],
    ["GET", "/models"],
    ["GET", "/mex"],
  ])("stay behind the admin group on %s %s", async (method, path) => {
    const { status, body } = await call(method, path);

    expect(status).toBe(403);
    expect(body).toMatchObject({ error: { code: "forbidden" } });
  });
});

describe("my keys", () => {
  it("creates a key for me and shows it once", async () => {
    const { status, body } = await call("POST", "/me/keys");
    const { key } = body as { key: string };

    expect(status).toBe(201);
    expect(api.keys.get(hashApiKey(key))).toMatchObject({ callerId: "ann" });
  });

  it("creates and revokes a key for my app", async () => {
    const { body } = await call("POST", "/me/apps/ann-bot/keys");
    const { key, prefix } = body as { key: string; prefix: string };
    const gone = await call("DELETE", `/me/apps/ann-bot/keys/${prefix}`);

    expect(api.keys.get(hashApiKey(key))).toMatchObject({
      callerId: "ann-bot",
    });
    expect(gone.status).toBe(200);
    expect(revoked(key)).toBeDefined();
  });

  it.each([
    ["I am", ann, "/me/keys"],
    ["I am", ann, "/me/apps/ann-bot/keys"],
    ["the app is", annBot, "/me/apps/ann-bot/keys"],
  ])("gives no new key while %s suspended", async (_who, caller, path) => {
    await api.store.putCaller({ ...caller, status: "suspended" });
    const before = api.keys.size;

    const { status } = await call("POST", path);

    expect(status).toBe(409);
    expect(api.keys.size).toBe(before);
  });

  it("still revokes while I am suspended", async () => {
    await api.store.putCaller({ ...ann, status: "suspended" });

    const { status } = await call("DELETE", "/me/keys/gw_ann");

    expect(status).toBe(200);
  });
});

describe("POST /me/apps", () => {
  const appsOfAnn = () =>
    [...api.callers.values()].filter(
      (caller) => caller.kind === "app" && caller.ownerId === ann.id,
    );

  it("makes an app I own with my limit", async () => {
    const { status, body } = await call("POST", "/me/apps", {
      name: "Report bot",
      grants: [claude, claude],
    });
    const { id } = body as { id: string };

    expect(status).toBe(201);
    expect(api.callers.get(id)).toEqual({
      kind: "app",
      id,
      name: "Report bot",
      ownerId: "ann",
      grants: [claude],
      limit: { tokens: 1000, period: "day" },
      status: "active",
    });
  });

  it.each([
    ["a model I lack", { grants: [gpt] }, 400, "grant_not_held"],
    ["a retired model", { grants: [gone] }, 400, "grant_retired"],
    ["no models", { grants: [] }, 400, "invalid_request"],
    ["another owner", { ownerId: "ben" }, 400, "invalid_request"],
    ["its own limit", { limit: null }, 400, "invalid_request"],
  ])("refuses %s", async (_name, change, status, code) => {
    const response = await call("POST", "/me/apps", {
      name: "Bot",
      grants: [claude],
      ...change,
    });

    expect(response.status).toBe(status);
    expect(response.body).toMatchObject({ error: { code } });
    expect(appsOfAnn()).toHaveLength(1);
  });

  it("stops at the cap", async () => {
    const make = () =>
      call("POST", "/me/apps", { name: "Bot", grants: [claude] });
    for (let n = appsOfAnn().length; n < MAX_APPS_PER_PERSON; n++) {
      expect((await make()).status).toBe(201);
    }

    const { status, body } = await make();

    expect(status).toBe(409);
    expect(body).toMatchObject({ error: { code: "too_many_apps" } });
    expect(appsOfAnn()).toHaveLength(MAX_APPS_PER_PERSON);
  });
});
