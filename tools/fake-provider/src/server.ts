import { Hono } from "hono";

export const FAKE_PROVIDER_KEY = "fake-provider-key";
export const FAKE_USAGE = { input: 11, output: 7 } as const;

export type FakeRequest = {
  readonly path: string;
  readonly headers: Headers;
  readonly body: unknown;
};

export type FakeProviderOptions = {
  readonly onRequest?: (request: FakeRequest) => void;
  readonly chunkDelayMs?: number;
};

type Flavor = "anthropic" | "openai";

const GREETING = ["Hello", " from", " fake"];

function errorBody(flavor: Flavor, type: string, message: string): unknown {
  return flavor === "anthropic"
    ? { type: "error", error: { type, message } }
    : { error: { message, type, code: null } };
}

function providerKey(flavor: Flavor, headers: Headers): string | undefined {
  return flavor === "anthropic"
    ? (headers.get("x-api-key") ?? undefined)
    : headers.get("authorization")?.replace(/^Bearer /, "");
}

function field(body: unknown, key: string): unknown {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[key]
    : undefined;
}

function sse(events: readonly (readonly [string | undefined, unknown])[]) {
  return events.map(([event, data]) => {
    const head = event === undefined ? "" : `event: ${event}\n`;
    return `${head}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;
  });
}

function anthropicEvents(model: string) {
  return sse([
    [
      "message_start",
      {
        type: "message_start",
        message: {
          id: "msg_fake",
          type: "message",
          role: "assistant",
          model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: FAKE_USAGE.input, output_tokens: 1 },
        },
      },
    ],
    [
      "content_block_start",
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
    ],
    ...GREETING.map(
      (text) =>
        [
          "content_block_delta",
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text },
          },
        ] as const,
    ),
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    [
      "message_delta",
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: FAKE_USAGE.output },
      },
    ],
    ["message_stop", { type: "message_stop" }],
  ]);
}

function openaiChunk(model: string, delta: object, finish: string | null) {
  return {
    id: "chatcmpl-fake",
    object: "chat.completion.chunk",
    created: 1766400000,
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function openaiEvents(model: string, includeUsage: boolean) {
  return sse([
    [undefined, openaiChunk(model, { role: "assistant", content: "" }, null)],
    ...GREETING.map(
      (content) => [undefined, openaiChunk(model, { content }, null)] as const,
    ),
    [undefined, openaiChunk(model, {}, "stop")],
    ...(includeUsage
      ? [
          [
            undefined,
            {
              ...openaiChunk(model, {}, null),
              choices: [],
              usage: {
                prompt_tokens: FAKE_USAGE.input,
                completion_tokens: FAKE_USAGE.output,
                total_tokens: FAKE_USAGE.input + FAKE_USAGE.output,
              },
            },
          ] as const,
        ]
      : []),
    [undefined, "[DONE]"],
  ]);
}

function anthropicMessage(model: string) {
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text: GREETING.join("") }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: FAKE_USAGE.input, output_tokens: FAKE_USAGE.output },
  };
}

function openaiCompletion(model: string) {
  return {
    id: "chatcmpl-fake",
    object: "chat.completion",
    created: 1766400000,
    model,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: GREETING.join("") },
        finish_reason: "stop",
      },
    ],
    usage: {
      prompt_tokens: FAKE_USAGE.input,
      completion_tokens: FAKE_USAGE.output,
      total_tokens: FAKE_USAGE.input + FAKE_USAGE.output,
    },
  };
}

function streamOf(parts: readonly string[], delayMs: number): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const part of parts) {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        controller.enqueue(encoder.encode(part));
      }
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream" },
  });
}

export function createFakeProviderApp(options: FakeProviderOptions = {}): Hono {
  const app = new Hono();
  const delayMs = options.chunkDelayMs ?? 0;

  const route = (path: string, flavor: Flavor) =>
    app.post(path, async (c) => {
      const reject = (status: 400 | 401, type: string, message: string) =>
        c.json(errorBody(flavor, type, message), status);

      if (providerKey(flavor, c.req.raw.headers) !== FAKE_PROVIDER_KEY) {
        return reject(401, "authentication_error", "invalid provider key");
      }
      const body: unknown = await c.req.json().catch(() => undefined);
      const model = field(body, "model");
      if (typeof model !== "string") {
        return reject(400, "invalid_request_error", "model is required");
      }
      options.onRequest?.({ path, headers: c.req.raw.headers, body });

      const streaming = field(body, "stream") === true;
      if (flavor === "anthropic") {
        return streaming
          ? streamOf(anthropicEvents(model), delayMs)
          : c.json(anthropicMessage(model));
      }
      const includeUsage =
        field(field(body, "stream_options"), "include_usage") === true;
      return streaming
        ? streamOf(openaiEvents(model, includeUsage), delayMs)
        : c.json(openaiCompletion(model));
    });

  route("/v1/messages", "anthropic");
  route("/v1/chat/completions", "openai");
  return app;
}
