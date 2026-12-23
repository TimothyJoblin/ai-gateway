// An admin's new key and model, followed through to the gateway's upstream call.
import { createAdminHarness } from "@gateway/admin-api/testing";
import { createConnectionUpstream, createGatewayApp } from "@gateway/gateway";
import { describe, expect, it } from "vitest";

function deployment() {
  const admin = createAdminHarness();
  let time = Date.parse("2026-12-22T10:00:00Z");
  const sent: { url: string; headers: Headers }[] = [];
  const gateway = createGatewayApp({
    store: {
      ...admin.store,
      getKey: async (hash) => admin.keys.get(hash),
      addUsage: async () => {},
    },
    providers: {},
    connectionUpstream: createConnectionUpstream({
      getConnection: admin.store.getConnection,
      readKey: async (id) => admin.secrets.get(id),
      now: () => new Date(time),
    }),
    now: () => new Date(time),
    log: () => {},
    waitUntil: () => {},
    fetch: async (input, init) => {
      const request = new Request(input, init);
      sent.push({ url: request.url, headers: request.headers });
      return Response.json({});
    },
  });
  return {
    admin,
    gateway,
    sent,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe.each([
  {
    provider: "anthropic",
    path: "/anthropic/v1/messages",
    url: "https://api.anthropic.com/v1/messages",
    header: "x-api-key",
    prefix: "",
  },
  {
    provider: "openai",
    path: "/openai/v1/chat/completions",
    url: "https://api.openai.com/v1/chat/completions",
    header: "authorization",
    prefix: "Bearer ",
  },
])("a new $provider key and model", (p) => {
  it("serves calls, then the replacement key", async () => {
    const d = deployment();
    const post = async (path: string, body?: unknown) =>
      (await d.admin.call("POST", path, body)).body as Record<string, string>;
    const connection = await post("/connections", {
      name: "Work",
      provider: p.provider,
      apiKey: "sk-first-0123456789",
    });
    await post("/models", {
      id: "work-model",
      upstreamModel: "real-model",
      connectionId: connection.id,
    });
    const caller = await post("/callers", {
      kind: "person",
      name: "Ann",
      cognitoSub: "sub-ann",
      grants: ["work-model"],
    });
    const { key } = await post(`/callers/${caller.id}/keys`);
    const call = () =>
      d.gateway.request(p.path, {
        method: "POST",
        headers: { "x-api-key": `${key}` },
        body: JSON.stringify({ model: "work-model", messages: [] }),
      });

    expect((await call()).status).toBe(200);
    expect(d.sent[0]?.url).toBe(p.url);
    expect(d.sent[0]?.headers.get(p.header)).toBe(
      `${p.prefix}sk-first-0123456789`,
    );

    await d.admin.call("PATCH", `/connections/${connection.id}`, {
      apiKey: "sk-second-0123456789",
    });
    d.advance(60_000);
    expect((await call()).status).toBe(200);
    expect(d.sent[1]?.headers.get(p.header)).toBe(
      `${p.prefix}sk-second-0123456789`,
    );

    const removal = await d.admin.call(
      "DELETE",
      `/connections/${connection.id}`,
    );
    expect(removal.status).toBe(409);
  });
});
