import { SSMClient } from "@aws-sdk/client-ssm";
import { aliasId, callerId, connectionId } from "@gateway/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ssmConnectionKeys } from "./connection-keys.js";
import { claims, createAdminHarness, NOW } from "./testing.js";

const KEY = "sk-ant-SECRET-0123456789-wxyz";

type Harness = ReturnType<typeof createAdminHarness>;

let api: Harness;
let logged: unknown[][];

beforeEach(() => {
  api = createAdminHarness();
  logged = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      logged.push(args);
    });
  }
});
afterEach(() => vi.restoreAllMocks());

const input = { name: "Work Claude", provider: "anthropic", apiKey: KEY };

async function create(body: object = input) {
  const response = await api.call("POST", "/connections", body);
  expect(response.status).toBe(201);
  return response.body as { id: string; baseUrl: string; keyHint: string };
}

const rows = () => JSON.stringify([...api.connections.values()]);
const allLogged = () => logged.flat().map(String).join("\n");

describe("creating an upstream key", () => {
  it("stores the key apart from the row and never returns it", async () => {
    const response = await api.call("POST", "/connections", input);

    expect(response).toEqual({
      status: 201,
      body: {
        id: expect.stringMatching(/^work-claude-[0-9a-f]{8}$/),
        name: "Work Claude",
        provider: "anthropic",
        baseUrl: "https://api.anthropic.com",
        keyHint: "wxyz",
        createdAt: NOW.toISOString(),
      },
    });
    const { id } = response.body as { id: string };
    expect(api.secrets).toEqual(new Map([[id, KEY]]));
    expect(rows()).not.toContain("SECRET");
    const listed = await api.call("GET", "/connections");
    expect(listed.body).toEqual({ connections: [response.body] });
  });

  it.each([
    ["openai", undefined, "https://api.openai.com/v1"],
    [
      "openai",
      "https://llm.example.com/v1beta/openai/",
      "https://llm.example.com/v1beta/openai",
    ],
    ["anthropic", "https://proxy.example.com/", "https://proxy.example.com"],
  ])("gives %s with %s the base URL %s", async (provider, baseUrl, stored) => {
    const made = await create({
      ...input,
      provider,
      ...(baseUrl === undefined ? {} : { baseUrl }),
    });

    expect(made.baseUrl).toBe(stored);
  });

  it("trims the key and gives no hint of a short one", async () => {
    const made = await create({ ...input, apiKey: "  short-key \n" });

    expect(made.keyHint).toBe("");
    expect([...api.secrets.values()]).toEqual(["short-key"]);
  });

  it.each([
    ["a missing name", { ...input, name: "" }],
    ["an unknown standard", { ...input, provider: KEY }],
    ["a key with a space", { ...input, apiKey: `${KEY} tail` }],
    ["a key with a control character", { ...input, apiKey: `${KEY}\u0007x` }],
    ["a key that is too long", { ...input, apiKey: KEY.repeat(200) }],
    ["a key in a list", { ...input, apiKey: [KEY] }],
    ["an unknown field", { ...input, extra: KEY }],
    ["the key as a field name", { ...input, [KEY]: true }],
    ["an http base URL", { ...input, baseUrl: "http://example.com" }],
    ["a base URL with a user", { ...input, baseUrl: `https://${KEY}@a.com` }],
    [
      "a base URL with a query",
      { ...input, baseUrl: `https://a.com?k=${KEY}` },
    ],
    ["a base URL with an empty query", { ...input, baseUrl: "https://a.com?" }],
    ["a base URL with a fragment", { ...input, baseUrl: "https://a.com#x" }],
    ["no URL at all", { ...input, baseUrl: KEY }],
    ["a body that is not JSON", `{"apiKey": "${KEY}"`],
    ["a body that is only the key", KEY],
  ])("refuses %s without repeating the key", async (_name, body) => {
    const response = await api.call("POST", "/connections", body);

    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).not.toContain("SECRET");
    expect(allLogged()).not.toContain("SECRET");
    expect(api.connections.size).toBe(0);
    expect(api.secrets.size).toBe(0);
  });

  it("says which field is wrong", async () => {
    const response = await api.call("POST", "/connections", {
      ...input,
      baseUrl: "http://example.com",
    });

    expect(response.body).toMatchObject({
      error: { message: expect.stringContaining("baseUrl: must be an https") },
    });
  });

  it("keeps a key store's own message out of the reply and the log", async () => {
    api.secretFailure.put = new Error(`ValidationException: bad value ${KEY}`);

    const response = await api.call("POST", "/connections", input);

    expect(response.status).toBe(500);
    expect(JSON.stringify(response.body)).not.toContain("SECRET");
    expect(allLogged()).toContain("could not store the key");
    expect(allLogged()).not.toContain("SECRET");
    expect(api.connections.size).toBe(0);
  });

  it("removes the stored key when the row cannot be written", async () => {
    api.store.putConnection = async () => {
      throw new Error("table down");
    };

    const response = await api.call("POST", "/connections", input);

    expect(response.status).toBe(500);
    expect(api.secrets.size).toBe(0);
    expect(allLogged()).not.toContain("SECRET");
  });
});

describe("replacing a key", () => {
  const next = "sk-ant-NEXT-9876543210-abcd";

  it("overwrites the key and the hint, and nothing else", async () => {
    const made = await create();

    const response = await api.call("PATCH", `/connections/${made.id}`, {
      apiKey: next,
    });

    expect(response).toEqual({
      status: 200,
      body: { ...made, keyHint: "abcd" },
    });
    expect(api.secrets.get(made.id)).toBe(next);
    expect(rows()).not.toContain("NEXT");
  });

  it.each([
    ["a new base URL", { apiKey: next, baseUrl: "https://elsewhere.com" }],
    ["a new standard", { apiKey: next, provider: "openai" }],
    ["no key", {}],
    ["a bad key", { apiKey: `${next} x` }],
  ])("refuses %s", async (_name, body) => {
    const made = await create();

    const response = await api.call("PATCH", `/connections/${made.id}`, body);

    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).not.toContain("NEXT");
    expect(api.secrets.get(made.id)).toBe(KEY);
    expect(api.connections.get(connectionId(made.id))).toEqual(made);
  });

  it("answers 404 for a key that does not exist and stores nothing", async () => {
    for (const id of ["nobody", "not%20an%20id"]) {
      const response = await api.call("PATCH", `/connections/${id}`, {
        apiKey: next,
      });
      expect(response.status).toBe(404);
    }
    expect(api.secrets.size).toBe(0);
  });
});

describe("models and their keys", () => {
  const model = (connection: string) => ({
    id: "claude-work",
    upstreamModel: "claude-x",
    connectionId: connection,
  });

  it("takes the API standard from the connection", async () => {
    const made = await create({ ...input, provider: "openai" });

    const response = await api.call("POST", "/models", model(made.id));

    expect(response).toEqual({
      status: 201,
      body: {
        ...model(made.id),
        provider: "openai",
        status: "active",
      },
    });
  });

  it("refuses an unknown connection", async () => {
    const response = await api.call("POST", "/models", model("nobody"));

    expect(response).toMatchObject({
      status: 400,
      body: { error: { code: "unknown_connection" } },
    });
    expect(api.aliases.size).toBe(0);
  });

  it("refuses a body that names both a standard and a connection", async () => {
    const made = await create();

    const response = await api.call("POST", "/models", {
      ...model(made.id),
      provider: "openai",
    });

    expect(response.status).toBe(400);
  });

  it("repoints to another key, keeps it, and returns to the deploy key", async () => {
    const first = await create();
    const second = await create({ ...input, name: "Second" });
    await api.call("POST", "/models", model(first.id));
    const repoint = async (body: object) =>
      (await api.call("PATCH", "/models/claude-work", body)).body;

    expect(
      await repoint({ upstreamModel: "claude-y", connectionId: second.id }),
    ).toMatchObject({ upstreamModel: "claude-y", connectionId: second.id });
    expect(await repoint({ upstreamModel: "claude-z" })).toMatchObject({
      connectionId: second.id,
    });
    expect(
      await repoint({ upstreamModel: "claude-z", connectionId: null }),
    ).not.toHaveProperty("connectionId");
    expect(api.aliases.get(aliasId("claude-work"))).not.toHaveProperty(
      "connectionId",
    );
  });

  it("refuses to repoint to a key for the other API", async () => {
    const made = await create();
    const other = await create({ ...input, provider: "openai" });
    await api.call("POST", "/models", model(made.id));

    const response = await api.call("PATCH", "/models/claude-work", {
      upstreamModel: "claude-x",
      connectionId: other.id,
    });

    expect(response).toMatchObject({
      status: 400,
      body: { error: { code: "provider_mismatch" } },
    });
    expect(api.aliases.get(aliasId("claude-work"))).toMatchObject({
      connectionId: made.id,
    });
  });
});

describe("removing a key", () => {
  const addAlias = async (id: string, connection: string) => {
    await api.call("POST", "/models", {
      id,
      upstreamModel: "claude-x",
      connectionId: connection,
    });
  };

  it("refuses while a model that is not retired uses it", async () => {
    const made = await create();
    await addAlias("claude-work", made.id);
    await api.call("PATCH", "/models/claude-work", { status: "deprecated" });

    const response = await api.call("DELETE", `/connections/${made.id}`);

    expect(response).toEqual({
      status: 409,
      body: {
        error: {
          code: "connection_in_use",
          message: "Work Claude is still used by claude-work",
        },
      },
    });
    expect(api.secrets.size).toBe(1);
    expect(api.connections.size).toBe(1);
  });

  it("removes the key and the row once only retired models used it", async () => {
    const made = await create();
    await addAlias("claude-work", made.id);
    await api.call("POST", "/models", {
      id: "claude-next",
      upstreamModel: "claude-x",
      provider: "anthropic",
    });
    await api.call("PATCH", "/models/claude-work", { status: "deprecated" });
    await api.call("PATCH", "/models/claude-work", {
      status: "retired",
      replacedBy: "claude-next",
    });

    const response = await api.call("DELETE", `/connections/${made.id}`);

    expect(response.status).toBe(200);
    expect(api.secrets.size).toBe(0);
    expect(api.connections.size).toBe(0);
  });

  it("finishes the job when sent again after the row would not delete", async () => {
    const made = await create();
    const remove = api.store.deleteConnection;
    api.store.deleteConnection = async () => {
      throw new Error("table down");
    };
    const failed = await api.call("DELETE", `/connections/${made.id}`);
    api.store.deleteConnection = remove;

    const retried = await api.call("DELETE", `/connections/${made.id}`);

    expect([failed.status, retried.status]).toEqual([500, 200]);
    expect(api.connections.size).toBe(0);
  });
});

describe("what staff see", () => {
  it("leaves the upstream model and key out of /me", async () => {
    const made = await create();
    await api.call("POST", "/models", {
      id: "claude-work",
      upstreamModel: "claude-x",
      connectionId: made.id,
    });
    await api.store.putCaller({
      kind: "person",
      id: callerId("ann"),
      name: "Ann",
      cognitoSub: "sub-ann",
      grants: [aliasId("claude-work")],
      limit: null,
      status: "active",
    });
    await api.store.putCaller({
      kind: "app",
      id: callerId("bot"),
      name: "Bot",
      ownerId: callerId("ann"),
      grants: [aliasId("claude-work")],
      limit: null,
      status: "active",
    });
    const staff = claims("[staff]", "sub-ann");

    const me = await api.call("GET", "/me", undefined, staff);
    const apps = await api.call("GET", "/me/apps", undefined, staff);

    const grant = {
      id: "claude-work",
      provider: "anthropic",
      status: "active",
    };
    expect(me.body).toMatchObject({ grants: [expect.anything()] });
    expect((me.body as { grants: unknown }).grants).toEqual([grant]);
    expect(
      (apps.body as { apps: { grants: unknown }[] }).apps[0]?.grants,
    ).toEqual([grant]);
  });
});

describe("the SSM key store", () => {
  /** A real client whose requests stop before the network. */
  function ssm(failWith?: string) {
    const sent: unknown[] = [];
    const client = new SSMClient({
      region: "local",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
      maxAttempts: 1,
      requestHandler: {
        handle: async (request: { body: string }) => {
          sent.push(JSON.parse(request.body));
          return {
            response: {
              statusCode: failWith === undefined ? 200 : 400,
              headers: {},
              body: new TextEncoder().encode(
                JSON.stringify(
                  failWith === undefined ? {} : { __type: failWith },
                ),
              ),
            },
          };
        },
      },
    });
    return { sent, keys: ssmConnectionKeys(client, "/stack/connections") };
  }

  it("writes a SecureString and may overwrite it", async () => {
    const { sent, keys } = ssm();

    await keys.put(connectionId("work"), KEY);

    expect(sent).toEqual([
      {
        Name: "/stack/connections/work",
        Value: KEY,
        Type: "SecureString",
        Overwrite: true,
      },
    ]);
  });

  it("treats a missing parameter as deleted", async () => {
    const { sent, keys } = ssm("ParameterNotFound");

    await keys.delete(connectionId("work"));

    expect(sent).toEqual([{ Name: "/stack/connections/work" }]);
  });

  it("reports any other failure to delete", async () => {
    const { keys } = ssm("AccessDeniedException");

    await expect(keys.delete(connectionId("work"))).rejects.toThrow();
  });
});
