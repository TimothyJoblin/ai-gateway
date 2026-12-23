import {
  aliasId,
  callerId,
  hashApiKey,
  periodKeyFromString,
} from "@gateway/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { claims, createAdminHarness } from "./testing.js";

type Harness = ReturnType<typeof createAdminHarness>;

const owner = callerId("owner");
const claude = aliasId("claude-a");
const claudeB = aliasId("claude-b");
const gpt = aliasId("gpt-a");

let api: Harness;

beforeEach(async () => {
  api = createAdminHarness();
  await api.store.putCaller({
    kind: "person",
    id: owner,
    name: "Owner",
    cognitoSub: "sub-owner",
    grants: [claude],
    limit: null,
    status: "active",
  });
  for (const [id, provider] of [
    [claude, "anthropic"],
    [claudeB, "anthropic"],
    [gpt, "openai"],
  ] as const) {
    await api.store.putAlias({
      id,
      provider,
      upstreamModel: `up-${id}`,
      status: "active",
    });
  }
});

const newApp = { kind: "app", name: "Billing Bot", ownerId: "owner" };

const createKey = async () => {
  const { body } = await api.call("POST", "/callers/owner/keys");
  return body as { key: string; prefix: string };
};

const routes = [
  ["GET", "/callers"],
  ["POST", "/callers"],
  ["PATCH", "/callers/owner"],
  ["GET", "/callers/owner/keys"],
  ["POST", "/callers/owner/keys"],
  ["DELETE", "/callers/owner/keys/gw_x"],
  ["GET", "/callers/owner/usage"],
  ["GET", "/models"],
  ["POST", "/models"],
  ["PATCH", "/models/claude-a"],
  ["POST", "/models/claude-a/move"],
  ["GET", "/users"],
  ["GET", "/connections"],
  ["POST", "/connections"],
  ["PATCH", "/connections/work"],
  ["DELETE", "/connections/work"],
] as const;

describe("admin group", () => {
  it.each(routes)("refuses %s %s without it", async (method, path) => {
    const { status, body } = await api.call(
      method,
      path,
      undefined,
      claims("[staff]"),
    );

    expect(status).toBe(403);
    expect(body).toMatchObject({ error: { code: "forbidden" } });
    expect(api.keys.size).toBe(0);
  });

  it.each([
    ["no claims at all", {}],
    ["no groups claim", claims(undefined)],
    ["a group that only contains the word", claims("[not-admins]")],
    ["a comma inside one group name", claims("[staff,admins]")],
  ])("refuses %s", async (_name, env) => {
    const { status } = await api.call("GET", "/callers", undefined, env);

    expect(status).toBe(403);
  });

  it.each([
    ["the string API Gateway sends", "[staff admins]"],
    ["a list", ["staff", "admins"]],
  ])("accepts %s", async (_name, groups) => {
    const { status } = await api.call(
      "GET",
      "/callers",
      undefined,
      claims(groups),
    );

    expect(status).toBe(200);
  });
});

describe("callers", () => {
  it("lists them", async () => {
    const { body } = await api.call("GET", "/callers");

    expect(body).toMatchObject({ callers: [{ id: "owner" }] });
  });

  it("creates an app with defaults", async () => {
    const { status, body } = await api.call("POST", "/callers", newApp);

    expect(status).toBe(201);
    expect(body).toMatchObject({
      ...newApp,
      id: expect.stringMatching(/^billing-bot-[0-9a-f]{8}$/),
      grants: [],
      limit: null,
      status: "active",
    });
    expect(api.callers.size).toBe(2);
  });

  it("creates a person with grants and a limit", async () => {
    const { status, body } = await api.call("POST", "/callers", {
      kind: "person",
      name: "Ann",
      cognitoSub: "sub-ann",
      grants: ["claude-a", "claude-a"],
      limit: { tokens: 5, period: "day" },
    });

    expect(status).toBe(201);
    expect(body).toMatchObject({
      grants: ["claude-a"],
      limit: { tokens: 5, period: "day" },
    });
  });

  it.each([
    ["not JSON", "{"],
    ["no name", { kind: "app", ownerId: "owner" }],
    ["a blank name", { ...newApp, name: "  " }],
    ["a person without a sub", { kind: "person", name: "Ann" }],
    ["an app without an owner", { kind: "app", name: "Bot" }],
    ["a missing owner", { ...newApp, ownerId: "nobody" }],
    ["an unknown grant", { ...newApp, grants: ["nope"] }],
    ["a zero limit", { ...newApp, limit: { tokens: 0, period: "day" } }],
    ["an unknown field", { ...newApp, status: "suspended" }],
  ])("rejects %s", async (_name, input) => {
    const { status, body } = await api.call("POST", "/callers", input);

    expect(status).toBe(400);
    expect(body).toMatchObject({ error: { code: "invalid_request" } });
    expect(api.callers.size).toBe(1);
  });

  it("patches only what was sent", async () => {
    await api.call("PATCH", "/callers/owner", {
      status: "suspended",
      limit: { tokens: 10, period: "month" },
    });
    const { body } = await api.call("PATCH", "/callers/owner", {
      limit: null,
      grants: ["claude-b"],
      name: "Renamed",
    });

    expect(body).toEqual({
      kind: "person",
      id: "owner",
      name: "Renamed",
      cognitoSub: "sub-owner",
      grants: ["claude-b"],
      limit: null,
      status: "suspended",
    });
    expect(api.callers.get("owner")).toEqual(body);
  });

  it.each([
    ["an empty patch", {}],
    ["a new kind", { kind: "app" }],
    ["an unknown status", { status: "gone" }],
    ["an unknown grant", { grants: ["nope"] }],
  ])("rejects %s", async (_name, patch) => {
    const { status } = await api.call("PATCH", "/callers/owner", patch);

    expect(status).toBe(400);
  });

  describe("app owner", () => {
    beforeEach(async () => {
      await api.store.putCaller({
        kind: "person",
        id: callerId("heir"),
        name: "Heir",
        cognitoSub: "sub-heir",
        grants: [],
        limit: null,
        status: "active",
      });
      for (const id of ["bot", "other-bot"]) {
        await api.store.putCaller({
          kind: "app",
          id: callerId(id),
          name: id,
          ownerId: owner,
          grants: [claude],
          limit: null,
          status: "active",
        });
      }
    });

    it("moves an app to another person and keeps the rest", async () => {
      const before = api.callers.get("bot");

      const { status, body } = await api.call("PATCH", "/callers/bot", {
        ownerId: "heir",
      });

      expect(status).toBe(200);
      expect(body).toEqual({ ...before, ownerId: "heir" });
      expect(api.callers.get("bot")).toEqual(body);
    });

    it.each([
      ["nobody", "nobody"],
      ["another app", "other-bot"],
      ["the app itself", "bot"],
    ])("cannot be %s", async (_name, ownerId) => {
      const before = api.callers.get("bot");

      const { status, body } = await api.call("PATCH", "/callers/bot", {
        ownerId,
      });

      expect(status).toBe(400);
      expect(body).toMatchObject({
        error: { message: "ownerId must name a person" },
      });
      expect(api.callers.get("bot")).toEqual(before);
    });

    it("is not something a person has", async () => {
      const before = api.callers.get("owner");

      const { status, body } = await api.call("PATCH", "/callers/owner", {
        name: "Renamed",
        ownerId: "heir",
      });

      expect(status).toBe(400);
      expect(body).toMatchObject({
        error: { message: "Only an app has an owner" },
      });
      expect(api.callers.get("owner")).toEqual(before);
    });
  });

  it.each(["nobody", "-bad-"])("answers 404 for caller %s", async (id) => {
    const { status } = await api.call("PATCH", `/callers/${id}`, {
      name: "x",
    });

    expect(status).toBe(404);
  });

  it("gives a Cognito user one person only", async () => {
    const { status, body } = await api.call("POST", "/callers", {
      kind: "person",
      name: "Owner again",
      cognitoSub: "sub-owner",
    });

    expect(status).toBe(409);
    expect(body).toMatchObject({ error: { code: "sub_taken" } });
  });
});

describe("users", () => {
  it("lists sign-in users and who already stands for them", async () => {
    api.users.push(
      { username: "zoe", sub: "sub-zoe", email: "zoe@example.com" },
      { username: "olive", sub: "sub-owner" },
    );

    const { status, body } = await api.call("GET", "/users");

    expect(status).toBe(200);
    expect(body).toEqual({
      users: [
        { username: "olive", sub: "sub-owner", callerId: "owner" },
        { username: "zoe", sub: "sub-zoe", email: "zoe@example.com" },
      ],
    });
  });
});

describe("keys", () => {
  it("returns a new key once and stores its hash", async () => {
    const { status, body } = await api.call("POST", "/callers/owner/keys");
    const { key, prefix } = body as { key: string; prefix: string };

    expect(status).toBe(201);
    expect(key.startsWith(prefix)).toBe(true);
    expect(api.keys.get(hashApiKey(key))).toMatchObject({ callerId: "owner" });
    expect(JSON.stringify([...api.keys.values()])).not.toContain(key);
  });

  it("lists keys without the key or its hash", async () => {
    const { key, prefix } = await createKey();

    const { body } = await api.call("GET", "/callers/owner/keys");

    expect(body).toEqual({
      keys: [{ prefix, createdAt: "2026-12-22T10:00:00.000Z" }],
    });
    expect(JSON.stringify(body)).not.toContain(key);
  });

  it("revokes by prefix, and again without error", async () => {
    const { key, prefix } = await createKey();
    const path = `/callers/owner/keys/${prefix}`;

    const first = await api.call("DELETE", path);
    const second = await api.call("DELETE", path);

    expect(first.body).toMatchObject({
      prefix,
      revokedAt: "2026-12-22T10:00:00.000Z",
    });
    expect(second).toEqual(first);
    expect(api.keys.get(hashApiKey(key))?.revokedAt).toBeDefined();
  });

  it("does not revoke another caller's key", async () => {
    const { key, prefix } = await createKey();
    const { body } = await api.call("POST", "/callers", newApp);
    const other = (body as { id: string }).id;

    const { status } = await api.call(
      "DELETE",
      `/callers/${other}/keys/${prefix}`,
    );

    expect(status).toBe(404);
    expect(api.keys.get(hashApiKey(key))?.revokedAt).toBeUndefined();
  });
});

describe("usage", () => {
  beforeEach(async () => {
    api.usage.set("owner|2026-12", { input: 7, output: 3 });
    api.usage.set("owner|2026-12-22", { input: 2, output: 1 });
    api.usage.set("owner|2026-11", { input: 90, output: 10 });
  });

  const usage = (query = "") =>
    api.call("GET", `/callers/owner/usage${query}`).then((r) => r.body);

  it("reads this month for a caller with no limit", async () => {
    expect(await usage()).toEqual({
      periodKey: "2026-12",
      input: 7,
      output: 3,
      limit: null,
      resetAt: null,
    });
  });

  it("reads today for a daily limit", async () => {
    await api.call("PATCH", "/callers/owner", {
      limit: { tokens: 100, period: "day" },
    });

    expect(await usage()).toEqual({
      periodKey: "2026-12-22",
      input: 2,
      output: 1,
      limit: { tokens: 100, period: "day" },
      resetAt: "2026-12-23T00:00:00.000Z",
    });
  });

  it("reads the period asked for", async () => {
    expect(
      await usage(`?period=${periodKeyFromString("2026-11")}`),
    ).toMatchObject({ periodKey: "2026-11", input: 90, output: 10 });
  });

  it("rejects a malformed period", async () => {
    const { status } = await api.call(
      "GET",
      "/callers/owner/usage?period=last-week",
    );

    expect(status).toBe(400);
  });
});

describe("models", () => {
  const alias = { id: "claude-c", provider: "anthropic", upstreamModel: "up" };

  it("lists aliases", async () => {
    const { body } = await api.call("GET", "/models");

    expect(body).toMatchObject({
      models: [{ id: "claude-a" }, { id: "claude-b" }, { id: "gpt-a" }],
    });
  });

  it("creates an active alias", async () => {
    const { status, body } = await api.call("POST", "/models", alias);

    expect(status).toBe(201);
    expect(body).toEqual({ ...alias, status: "active" });
    expect(api.aliases.get("claude-c")).toEqual(body);
  });

  it("refuses to overwrite an alias", async () => {
    const { status } = await api.call("POST", "/models", {
      ...alias,
      id: "claude-a",
    });

    expect(status).toBe(409);
    expect(api.aliases.get("claude-a")?.upstreamModel).toBe("up-claude-a");
  });

  it.each([
    ["a bad id", { ...alias, id: "has space" }],
    ["an unknown provider", { ...alias, provider: "other" }],
    ["an empty upstream", { ...alias, upstreamModel: "" }],
  ])("rejects %s", async (_name, input) => {
    const { status } = await api.call("POST", "/models", input);

    expect(status).toBe(400);
  });

  it("repoints, deprecates and retires", async () => {
    const path = "/models/claude-a";
    await api.call("PATCH", path, { upstreamModel: "up-new" });
    await api.call("PATCH", path, { status: "deprecated" });
    const { body } = await api.call("PATCH", path, {
      status: "retired",
      replacedBy: "claude-b",
    });

    expect(body).toEqual({
      id: "claude-a",
      provider: "anthropic",
      upstreamModel: "up-new",
      status: "retired",
      replacedBy: "claude-b",
    });
    expect(api.aliases.get("claude-a")).toEqual(body);
  });

  it.each([
    [{ status: "retired", replacedBy: "claude-b" }, 409, "not_deprecated"],
    [{ status: "retired" }, 400, "invalid_request"],
    [{ status: "active" }, 400, "invalid_request"],
    [{ upstreamModel: "x", status: "deprecated" }, 400, "invalid_request"],
  ])("rejects the change %j", async (patch, status, code) => {
    const response = await api.call("PATCH", "/models/claude-a", patch);

    expect(response).toMatchObject({ status, body: { error: { code } } });
    expect(api.aliases.get("claude-a")?.status).toBe("active");
  });

  it("answers 404 for a missing alias", async () => {
    const { status } = await api.call("PATCH", "/models/nope", {
      status: "deprecated",
    });

    expect(status).toBe(404);
  });

  describe("deleting", () => {
    const retire = async (id: string, replacedBy: string) => {
      await api.call("PATCH", `/models/${id}`, { status: "deprecated" });
      await api.call("PATCH", `/models/${id}`, {
        status: "retired",
        replacedBy,
      });
    };

    it("removes a retired alias and the access to it", async () => {
      const { body } = await api.call("POST", "/callers", {
        ...newApp,
        grants: ["claude-a", "gpt-a"],
      });
      const { id } = z.object({ id: z.string() }).parse(body);
      await retire("claude-a", "claude-b");

      const { status } = await api.call("DELETE", "/models/claude-a");

      expect(status).toBe(200);
      expect(api.aliases.has("claude-a")).toBe(false);
      expect(api.callers.get(id)?.grants).toEqual(["gpt-a"]);
      expect((await api.call("DELETE", "/models/claude-a")).status).toBe(404);
    });

    it("passes its replacement on to the aliases it replaced", async () => {
      await api.call("POST", "/models", {
        id: "claude-c",
        provider: "anthropic",
        upstreamModel: "up-c",
      });
      await retire("claude-a", "claude-b");
      await retire("claude-b", "claude-c");

      await api.call("DELETE", "/models/claude-b");

      expect(api.aliases.get("claude-a")).toMatchObject({
        status: "retired",
        replacedBy: "claude-c",
      });
    });

    it.each(["active", "deprecated"])("refuses an %s alias", async (state) => {
      if (state === "deprecated") {
        await api.call("PATCH", "/models/claude-a", { status: state });
      }

      expect(await api.call("DELETE", "/models/claude-a")).toMatchObject({
        status: 409,
        body: { error: { code: "not_retired" } },
      });
      expect(api.aliases.get("claude-a")?.status).toBe(state);
    });
  });

  it("moves grants and counts the callers changed", async () => {
    await api.call("POST", "/callers", { ...newApp, grants: ["gpt-a"] });

    const { body } = await api.call("POST", "/models/claude-a/move", {
      to: "claude-b",
    });
    const again = await api.call("POST", "/models/claude-a/move", {
      to: "claude-b",
    });

    expect(body).toEqual({ moved: 1 });
    expect(again.body).toEqual({ moved: 0 });
    expect(api.callers.get("owner")?.grants).toEqual(["claude-b"]);
  });

  it.each([
    ["claude-a", "gpt-a", 400, "provider_mismatch"],
    ["claude-a", "nope", 400, "unknown_to"],
    ["nope", "claude-a", 404, "unknown_from"],
  ])("refuses to move %s to %s", async (from, to, status, code) => {
    const response = await api.call("POST", `/models/${from}/move`, { to });

    expect(response).toMatchObject({ status, body: { error: { code } } });
    expect(api.callers.get("owner")?.grants).toEqual(["claude-a"]);
  });
});

describe("errors", () => {
  it("uses the error shape for an unknown route", async () => {
    const { status, body } = await api.call("GET", "/nope");

    expect(status).toBe(404);
    expect(body).toMatchObject({ error: { code: "not_found" } });
  });

  it("hides the cause of an internal error", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    api.store.listCallers = async () => {
      throw new Error("table AiGateway-secret is gone");
    };

    const { status, body } = await api.call("GET", "/callers");

    expect(status).toBe(500);
    expect(body).toEqual({
      error: { code: "internal_error", message: "Internal error" },
    });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
