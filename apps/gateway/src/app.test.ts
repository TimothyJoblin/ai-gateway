import type { DenyReason } from "@gateway/core";
import { FAKE_PROVIDER_KEY, FAKE_USAGE } from "@gateway/fake-provider";
import { describe, expect, it } from "vitest";
import { ANTHROPIC_PATH, createHarness, KEYS, OPENAI_PATH } from "./testing.js";

const prompt = [{ role: "user", content: "hi" }];

const providers = [
  {
    name: "anthropic",
    path: ANTHROPIC_PATH,
    alias: "claude-standard",
    upstreamModel: "claude-upstream-x",
    extra: { max_tokens: 16 },
  },
  {
    name: "openai",
    path: OPENAI_PATH,
    alias: "gpt-standard",
    upstreamModel: "gpt-upstream-x",
    extra: {},
  },
] as const;

describe.each(providers)("$name proxy", (p) => {
  it.each([false, true])("forwards a call (stream=%s)", async (stream) => {
    const h = createHarness();
    const res = await h.post(p.path, {
      model: p.alias,
      messages: prompt,
      stream,
      ...p.extra,
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Hello");
    expect(text).toContain("from");

    expect(h.upstream).toHaveLength(1);
    const seen = h.upstream[0];
    expect(seen?.body).toMatchObject({ model: p.upstreamModel });
    const sentKey =
      p.name === "anthropic"
        ? seen?.headers.get("x-api-key")
        : seen?.headers.get("authorization");
    expect(sentKey).toContain(FAKE_PROVIDER_KEY);
    expect([...(seen?.headers.values() ?? [])].join(" ")).not.toContain(
      KEYS.ann,
    );

    await h.settled();
    expect(await h.usageOf("ann")).toEqual(FAKE_USAGE);
  });

  it("returns the model alias echo as the upstream model in the body", async () => {
    const h = createHarness();
    const res = await h.post(p.path, {
      model: p.alias,
      messages: prompt,
      ...p.extra,
    });
    expect(await res.json()).toMatchObject({ model: p.upstreamModel });
  });

  it("accepts both header styles", async () => {
    const h = createHarness();
    const body = { model: p.alias, messages: prompt, ...p.extra };
    const a = await h.post(p.path, body, { "x-api-key": KEYS.ann });
    const b = await h.post(p.path, body, {
      authorization: `Bearer ${KEYS.ann}`,
    });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
  });

  it.each([
    ["not json", "{nope"],
    ["an array", "[]"],
    ["no model", JSON.stringify({ messages: prompt })],
    ["a numeric model", JSON.stringify({ model: 5 })],
  ])("returns 400 for a body that is %s", async (_label, body) => {
    const h = createHarness();
    const res = await h.post(p.path, body);
    expect(res.status).toBe(400);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json).toEqual(
      p.name === "anthropic"
        ? {
            type: "error",
            error: {
              type: "invalid_request_error",
              message: expect.any(String),
            },
          }
        : {
            error: {
              type: "invalid_request_error",
              message: expect.any(String),
              code: "invalid_request",
            },
          },
    );
    expect(h.upstream).toHaveLength(0);
  });

  it("passes an upstream 500 through and records no usage", async () => {
    const h = createHarness({
      fetch: async () =>
        new Response('{"boom":true}', {
          status: 500,
          headers: { "content-type": "application/json", "x-up": "1" },
        }),
    });
    const res = await h.post(p.path, { model: p.alias, messages: prompt });
    expect(res.status).toBe(500);
    expect(res.headers.get("x-up")).toBe("1");
    expect(await res.text()).toBe('{"boom":true}');
    expect(await h.usageOf("ann")).toEqual({ input: 0, output: 0 });
  });

  it("meters the full stream when the client disconnects after the first chunk", async () => {
    const h = createHarness({ chunkDelayMs: 5 });
    const client = new AbortController();
    const res = await h.post(
      p.path,
      { model: p.alias, messages: prompt, stream: true, ...p.extra },
      { "x-api-key": KEYS.ann },
      client.signal,
    );
    const reader = res.body?.getReader();
    const first = await reader?.read();
    expect(first?.done).toBe(false);
    client.abort();
    await reader?.cancel();

    await h.settled();
    expect(await h.usageOf("ann")).toEqual(FAKE_USAGE);
    expect(h.upstreamAborted()).toBe(false);
    expect(h.parsedLogs()).toEqual([
      expect.objectContaining({ status: 200, ...FAKE_USAGE }),
    ]);
  });

  it.each([false, true])(
    "returns the full reply when recording usage fails (stream=%s)",
    async (stream) => {
      const h = createHarness({ failAddUsage: true });
      const res = await h.post(p.path, {
        model: p.alias,
        messages: prompt,
        stream,
        ...p.extra,
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("Hello");
      if (stream) {
        expect(text).toContain(
          p.name === "anthropic" ? "message_stop" : "[DONE]",
        );
      } else {
        expect(JSON.parse(text)).toMatchObject({ model: p.upstreamModel });
      }
      await h.settled();
      expect(h.parsedLogs()).toEqual([
        expect.objectContaining({
          status: 200,
          ...FAKE_USAGE,
          usageError: true,
        }),
      ]);
    },
  );
});

describe("openai stream options", () => {
  it("sets include_usage even when the client did not", async () => {
    const h = createHarness();
    const res = await h.post(OPENAI_PATH, {
      model: "gpt-standard",
      messages: prompt,
      stream: true,
    });
    await res.text();
    expect(h.upstream[0]?.body).toMatchObject({
      stream_options: { include_usage: true },
    });
  });

  it("keeps other stream options the client sent", async () => {
    const h = createHarness();
    const res = await h.post(OPENAI_PATH, {
      model: "gpt-standard",
      messages: prompt,
      stream: true,
      stream_options: { include_obfuscation: false },
    });
    await res.text();
    expect(h.upstream[0]?.body).toMatchObject({
      stream_options: { include_usage: true, include_obfuscation: false },
    });
  });

  it("leaves non-streamed bodies without stream_options", async () => {
    const h = createHarness();
    await (
      await h.post(OPENAI_PATH, { model: "gpt-standard", messages: prompt })
    ).text();
    expect(h.upstream[0]?.body).not.toHaveProperty("stream_options");
  });
});

describe("stream splitting through the gateway", () => {
  it("counts usage when an SSE line is split across upstream chunks", async () => {
    const line = `data: ${JSON.stringify({ usage: { prompt_tokens: 11, completion_tokens: 7 } })}\n\n`;
    const cut = 20;
    const encoder = new TextEncoder();
    const h = createHarness({
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(encoder.encode(line.slice(0, cut)));
              c.enqueue(encoder.encode(line.slice(cut)));
              c.close();
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    });
    const res = await h.post(OPENAI_PATH, {
      model: "gpt-standard",
      messages: prompt,
      stream: true,
    });
    expect(await res.text()).toBe(line);
    await h.settled();
    expect(await h.usageOf("ann")).toEqual({ input: 11, output: 7 });
  });
});

type DenyCase = {
  reason: DenyReason;
  key?: string;
  model: string;
  path?: string;
  status: number;
  type: string;
  message: RegExp;
};

const denials: DenyCase[] = [
  {
    reason: "bad_key",
    key: "nope",
    model: "claude-standard",
    status: 401,
    type: "authentication_error",
    message: /Invalid/,
  },
  {
    reason: "revoked_key",
    key: KEYS.revoked,
    model: "claude-standard",
    status: 401,
    type: "authentication_error",
    message: /revoked/,
  },
  {
    reason: "suspended",
    key: KEYS.suspended,
    model: "claude-standard",
    status: 403,
    type: "permission_error",
    message: /suspended/,
  },
  {
    reason: "no_grant",
    key: KEYS.nogrant,
    model: "claude-standard",
    status: 403,
    type: "permission_error",
    message: /no access/,
  },
  {
    reason: "unknown_model",
    model: "mystery",
    status: 404,
    type: "not_found_error",
    message: /mystery/,
  },
  {
    reason: "retired",
    model: "claude-gone",
    status: 404,
    type: "not_found_error",
    message: /use claude-standard/,
  },
  {
    reason: "wrong_endpoint",
    model: "gpt-standard",
    status: 400,
    type: "invalid_request_error",
    message: /\/openai\/v1\/chat\/completions/,
  },
  {
    reason: "over_limit",
    key: KEYS.limited,
    model: "claude-standard",
    status: 429,
    type: "rate_limit_error",
    message: /limit/,
  },
];

describe("denials", () => {
  it.each(denials)("anthropic shape for $reason", async (d) => {
    const h = createHarness();
    if (d.reason === "over_limit") {
      await h.seedUsage("limited", { input: 1, output: 0 });
    }
    const res = await h.post(
      ANTHROPIC_PATH,
      { model: d.model, max_tokens: 1, messages: prompt },
      { "x-api-key": d.key ?? KEYS.ann },
    );
    expect(res.status).toBe(d.status);
    const json = (await res.json()) as {
      type: string;
      error: { type: string; message: string };
    };
    expect(json.type).toBe("error");
    expect(json.error.type).toBe(d.type);
    expect(json.error.message).toMatch(d.message);
    expect(h.upstream).toHaveLength(0);
    if (d.reason === "over_limit") {
      expect(res.headers.get("retry-after")).toBe(String(14 * 3600));
    } else {
      expect(res.headers.has("retry-after")).toBe(false);
    }
  });

  it("uses the openai shape with the deny reason as code", async () => {
    const h = createHarness();
    const res = await h.post(OPENAI_PATH, {
      model: "claude-standard",
      messages: prompt,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        type: "invalid_request_error",
        code: "wrong_endpoint",
        message: expect.stringContaining("/anthropic/v1/messages"),
      },
    });
  });

  it("returns 401 in the openai shape when no key is sent", async () => {
    const h = createHarness();
    const res = await h.post(OPENAI_PATH, { model: "gpt-standard" }, {});
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      error: { type: "authentication_error", code: "bad_key" },
    });
  });
});

describe("deprecated aliases", () => {
  it("sets x-gateway-deprecated and still forwards", async () => {
    const h = createHarness();
    const res = await h.post(ANTHROPIC_PATH, {
      model: "claude-old",
      max_tokens: 1,
      messages: prompt,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-gateway-deprecated")).toBe("true");
    expect(h.upstream[0]?.body).toMatchObject({ model: "claude-upstream-old" });
  });

  it("does not set the header for active aliases", async () => {
    const h = createHarness();
    const res = await h.post(ANTHROPIC_PATH, {
      model: "claude-standard",
      max_tokens: 1,
      messages: prompt,
    });
    expect(res.headers.has("x-gateway-deprecated")).toBe(false);
  });
});

describe("logging", () => {
  it("never logs request bodies, replies or keys", async () => {
    const word = "zxqvortexword";
    const h = createHarness();
    const body = (model: string, stream: boolean) => ({
      model,
      max_tokens: 4,
      stream,
      messages: [{ role: "user", content: `tell me about ${word}` }],
    });
    for (const stream of [false, true]) {
      await (
        await h.post(ANTHROPIC_PATH, body("claude-standard", stream))
      ).text();
      await (await h.post(OPENAI_PATH, body("gpt-standard", stream))).text();
    }
    await h.post(ANTHROPIC_PATH, body(`${word}-model`, false));
    await h.post(ANTHROPIC_PATH, body("claude-standard", false), {
      "x-api-key": `${word}-key`,
    });

    await h.settled();
    expect(h.logs.length).toBe(6);
    const all = h.logs.join("\n");
    for (const secret of [
      word,
      KEYS.ann,
      `${word}-key`,
      FAKE_PROVIDER_KEY,
      "Hello",
    ]) {
      expect(all).not.toContain(secret);
    }
    expect(h.parsedLogs()[0]).toEqual({
      callerId: "ann",
      alias: "claude-standard",
      upstreamModel: "claude-upstream-x",
      status: 200,
      input: 11,
      output: 7,
      ms: expect.any(Number),
    });
  });
});

describe("health", () => {
  it("answers GET /health", async () => {
    const h = createHarness();
    const res = await h.gateway.fetch(new Request("http://gateway/health"));
    expect(res.status).toBe(200);
  });
});

describe.each(providers)("$name proxy without a configured provider", (p) => {
  it("returns 503 in the provider's error shape and calls nothing", async () => {
    const h = createHarness({ providers: {} });
    const res = await h.post(p.path, { model: p.alias, messages: prompt });

    expect(res.status).toBe(503);
    const message = expect.stringContaining("not configured");
    expect(await res.json()).toEqual(
      p.name === "anthropic"
        ? { type: "error", error: { type: "api_error", message } }
        : {
            error: {
              type: "api_error",
              message,
              code: "provider_not_configured",
            },
          },
    );
    expect(h.upstream).toHaveLength(0);
  });

  it("still rejects a bad key with 401", async () => {
    const h = createHarness({ providers: {} });
    const res = await h.post(
      p.path,
      { model: p.alias, messages: prompt },
      { "x-api-key": "gw_nope" },
    );
    expect(res.status).toBe(401);
  });
});

describe("origin secret", () => {
  const body = { model: "claude-standard", messages: prompt, max_tokens: 16 };
  const withSecret = (secret?: string) => ({
    "x-api-key": KEYS.ann,
    ...(secret === undefined ? {} : { "x-origin-secret": secret }),
  });

  it.each([
    ["missing", undefined],
    ["wrong", "nope"],
    ["a prefix", "s3cre"],
  ])("answers 403 when the header is %s", async (_label, sent) => {
    const h = createHarness({ originSecret: "s3cret" });
    const call = await h.post(ANTHROPIC_PATH, body, withSecret(sent));
    const health = await h.gateway.request("/health", {
      headers: withSecret(sent),
    });

    expect(call.status).toBe(403);
    expect(health.status).toBe(403);
    expect(h.upstream).toHaveLength(0);
  });

  it("serves the call when the header matches and keeps it from upstream", async () => {
    const h = createHarness({ originSecret: "s3cret" });
    const call = await h.post(ANTHROPIC_PATH, body, withSecret("s3cret"));

    expect(call.status).toBe(200);
    expect(h.upstream[0]?.headers.get("x-origin-secret")).toBeNull();
  });
});
