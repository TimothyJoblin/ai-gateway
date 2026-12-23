import { PassThrough } from "node:stream";
import { aliasId, callerId, hashApiKey, usagePeriodKey } from "@gateway/core";
import {
  createFakeProviderApp,
  FAKE_PROVIDER_KEY,
  FAKE_USAGE,
} from "@gateway/fake-provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGatewayApp } from "./app.js";
import { createStreamingHandler } from "./lambda-stream.js";
import { createMemoryStore } from "./memory-store.js";

type Metadata = { statusCode: number; headers: Record<string, string> };

let metadata: Metadata | undefined;

beforeEach(() => {
  metadata = undefined;
  vi.stubGlobal("awslambda", {
    streamifyResponse: <H>(handler: H) => handler,
    HttpResponseStream: {
      from: (stream: unknown, sent: Metadata) => {
        metadata = sent;
        return stream;
      },
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

const caller = {
  kind: "app",
  id: callerId("app"),
  name: "app",
  ownerId: callerId("owner"),
  grants: [aliasId("claude-standard")],
  limit: null,
  status: "active",
} as const;

function functionUrlEvent(body: unknown) {
  return {
    version: "2.0",
    rawPath: "/anthropic/v1/messages",
    rawQueryString: "",
    headers: { "content-type": "application/json", "x-api-key": "gw_app" },
    requestContext: {
      domainName: "abc.lambda-url.ap-southeast-2.on.aws",
      http: { method: "POST" },
    },
    body: JSON.stringify(body),
    isBase64Encoded: false,
  };
}

describe("streaming Lambda handler", () => {
  it("finishes the reply first and returns only after usage is stored", async () => {
    const store = createMemoryStore({
      callers: [caller],
      aliases: [
        {
          id: aliasId("claude-standard"),
          provider: "anthropic",
          upstreamModel: "claude-upstream-x",
          status: "active",
        },
      ],
      keys: [
        {
          hash: hashApiKey("gw_app"),
          callerId: caller.id,
          prefix: "gw_app",
          createdAt: "2026-12-22T00:00:00.000Z",
        },
      ],
    });
    const gate = Promise.withResolvers<void>();
    const fake = createFakeProviderApp();
    const now = new Date("2026-12-22T10:00:00Z");
    const handler = createStreamingHandler((waitUntil) =>
      createGatewayApp({
        store: {
          ...store,
          addUsage: async (...args) => {
            await gate.promise;
            await store.addUsage(...args);
          },
        },
        providers: {
          anthropic: { baseUrl: "http://fake", apiKey: FAKE_PROVIDER_KEY },
        },
        connectionUpstream: async () => undefined,
        now: () => now,
        log: () => {},
        waitUntil,
        fetch: async (input, init) => fake.fetch(new Request(input, init)),
      }),
    );

    const responseStream = new PassThrough();
    const chunks: Buffer[] = [];
    responseStream.on("data", (chunk: Buffer) => chunks.push(chunk));
    const replyEnded = new Promise((resolve) =>
      responseStream.on("end", resolve),
    );
    let returned = false;
    const invocation = handler(
      functionUrlEvent({
        model: "claude-standard",
        max_tokens: 16,
        stream: true,
        messages: [{ role: "user", content: "hi" }],
      }),
      responseStream,
      {},
    ).then(() => {
      returned = true;
    });

    await replyEnded;
    expect(metadata?.statusCode).toBe(200);
    expect(metadata?.headers["content-type"]).toContain("text/event-stream");
    expect(Buffer.concat(chunks).toString()).toContain("message_stop");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(returned).toBe(false);

    gate.resolve();
    await invocation;
    expect(
      await store.getUsage(caller.id, usagePeriodKey(caller, now)),
    ).toEqual(FAKE_USAGE);
  });
});
