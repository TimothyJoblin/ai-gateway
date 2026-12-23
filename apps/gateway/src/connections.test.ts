import {
  type Connection,
  type ConnectionId,
  connectionId,
  type Provider,
} from "@gateway/core";
import { FAKE_PROVIDER_KEY } from "@gateway/fake-provider";
import { type ServerType, serve } from "@hono/node-server";
import { afterEach, describe, expect, it } from "vitest";
import {
  createConnectionUpstream,
  UPSTREAM_CACHE_MS,
} from "./connection-upstream.js";
import { ANTHROPIC_PATH, createHarness, OPENAI_PATH } from "./testing.js";

const KEY = "sk-upstream-SECRET-0123456789";
const prompt = [{ role: "user", content: "hi" }];

function connection(
  id: string,
  provider: Provider,
  baseUrl: string,
): Connection {
  return {
    id: connectionId(id),
    name: id,
    provider,
    baseUrl,
    keyHint: "6789",
    createdAt: "2026-12-22T10:00:00.000Z",
  };
}

/** The table and SSM, with a clock that only moves when told to. */
function world(...connections: Connection[]) {
  const rows = new Map<ConnectionId, Connection>(
    connections.map((c) => [c.id, c]),
  );
  const keys = new Map<ConnectionId, string>(
    connections.map((c) => [c.id, KEY]),
  );
  let time = 0;
  const reads = { count: 0, fail: false };
  const resolve = createConnectionUpstream({
    getConnection: async (id) => rows.get(id),
    readKey: async (id) => {
      reads.count += 1;
      if (reads.fail) throw new Error("throttled");
      return keys.get(id);
    },
    now: () => new Date(time),
  });
  return {
    keys,
    reads,
    resolve,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const sent: { url: string; headers: Headers; body: unknown }[] = [];
const record: typeof globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  sent.push({
    url: request.url,
    headers: request.headers,
    body: await request.json(),
  });
  return Response.json({});
};
afterEach(() => {
  sent.length = 0;
});

const claude = { model: "claude-keyed", max_tokens: 1, messages: prompt };
const gpt = { model: "gpt-keyed", messages: prompt };

describe("an alias with its own key", () => {
  it.each([
    {
      provider: "anthropic" as const,
      baseUrl: "https://proxy.example.com",
      path: ANTHROPIC_PATH,
      body: claude,
      url: "https://proxy.example.com/v1/messages",
      header: "x-api-key",
      value: KEY,
      upstreamModel: "claude-upstream-keyed",
    },
    {
      provider: "openai" as const,
      baseUrl: "https://llm.example.com/v1beta/openai",
      path: OPENAI_PATH,
      body: gpt,
      url: "https://llm.example.com/v1beta/openai/chat/completions",
      header: "authorization",
      value: `Bearer ${KEY}`,
      upstreamModel: "gpt-upstream-keyed",
    },
  ])("calls the $provider connection's host with its key", async (p) => {
    const id = p.provider === "anthropic" ? "work-claude" : "work-openai";
    const w = world(connection(id, p.provider, p.baseUrl));
    const h = createHarness({ connectionUpstream: w.resolve, fetch: record });

    const res = await h.post(p.path, p.body);

    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(p.url);
    expect(sent[0]?.headers.get(p.header)).toBe(p.value);
    expect(sent[0]?.body).toMatchObject({ model: p.upstreamModel });
    expect([...(sent[0]?.headers.values() ?? [])].join(" ")).not.toContain(
      FAKE_PROVIDER_KEY,
    );
    await h.settled();
    expect(h.logs.join("\n")).not.toContain("SECRET");
  });

  it("answers 503 without falling back to the deploy-time key", async () => {
    const h = createHarness({
      connectionUpstream: world().resolve,
      fetch: record,
    });

    const res = await h.post(ANTHROPIC_PATH, claude);

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      error: { message: expect.stringContaining("upstream key") },
    });
    expect(sent).toHaveLength(0);
  });

  it("picks up a replaced key once the cache expires", async () => {
    const w = world(
      connection("work-claude", "anthropic", "https://a.example.com"),
    );
    const h = createHarness({ connectionUpstream: w.resolve, fetch: record });
    const keyOfNextCall = async () => {
      await h.post(ANTHROPIC_PATH, claude);
      return sent.at(-1)?.headers.get("x-api-key");
    };

    expect(await keyOfNextCall()).toBe(KEY);
    w.keys.set(connectionId("work-claude"), "sk-replaced");
    w.advance(UPSTREAM_CACHE_MS - 1);
    expect(await keyOfNextCall()).toBe(KEY);
    expect(w.reads.count).toBe(1);
    w.advance(1);
    expect(await keyOfNextCall()).toBe("sk-replaced");
  });

  it("does not remember a miss or a failure", async () => {
    const id = connectionId("work-claude");
    const w = world(connection(id, "anthropic", "https://a.example.com"));
    const h = createHarness({ connectionUpstream: w.resolve, fetch: record });
    const status = async () => (await h.post(ANTHROPIC_PATH, claude)).status;

    w.keys.delete(id);
    expect(await status()).toBe(503);
    w.reads.fail = true;
    expect(await status()).toBe(502);
    w.reads.fail = false;
    w.keys.set(id, KEY);
    expect(await status()).toBe(200);
  });

  it("removes a key that the provider's error quotes back", async () => {
    const w = world(
      connection("work-openai", "openai", "https://a.example.com/v1"),
    );
    const h = createHarness({
      connectionUpstream: w.resolve,
      fetch: async () =>
        Response.json(
          { error: { message: `Incorrect API key: ${KEY}` } },
          { status: 401 },
        ),
    });

    const res = await h.post(OPENAI_PATH, gpt);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { message: "Incorrect API key: [redacted]" },
    });
  });
});

describe("a provider that redirects", () => {
  const servers: ServerType[] = [];
  const listen = (fetch: (request: Request) => Response) =>
    new Promise<string>((resolve) => {
      const server = serve({ fetch, port: 0, hostname: "127.0.0.1" }, (info) =>
        resolve(`http://127.0.0.1:${info.port}`),
      );
      servers.push(server);
    });
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
  });

  it.each([301, 302, 307, 308])(
    "gets no second request on a %s",
    async (status) => {
      const elsewhere: Headers[] = [];
      const target = await listen((request) => {
        elsewhere.push(request.headers);
        return Response.json({});
      });
      const provider = await listen(
        () =>
          new Response(null, {
            status,
            headers: { location: `${target}/v1/messages` },
          }),
      );
      const w = world(connection("work-claude", "anthropic", provider));
      const h = createHarness({
        connectionUpstream: w.resolve,
        fetch: globalThis.fetch,
      });

      const res = await h.post(ANTHROPIC_PATH, claude);

      expect(res.status).toBe(502);
      expect(res.headers.has("location")).toBe(false);
      expect(elsewhere).toHaveLength(0);
    },
  );
});
