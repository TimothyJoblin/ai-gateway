import Anthropic from "@anthropic-ai/sdk";
import { createFakeProviderApp, FAKE_USAGE } from "@gateway/fake-provider";
import { type ServerType, serve } from "@hono/node-server";
import OpenAI from "openai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, type Harness, KEYS } from "../src/testing.js";

type Listening = { server: ServerType; url: string };

function listen(fetch: (request: Request) => Response | Promise<Response>) {
  return new Promise<Listening>((resolve) => {
    const server = serve({ fetch, port: 0, hostname: "127.0.0.1" }, (info) =>
      resolve({ server, url: `http://127.0.0.1:${info.port}` }),
    );
  });
}

function close({ server }: Listening) {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
    if ("closeAllConnections" in server) server.closeAllConnections();
  });
}

let fake: Listening;
let gateway: Listening;
let harness: Harness;

beforeAll(async () => {
  fake = await listen(createFakeProviderApp().fetch);
  harness = createHarness({ upstreamUrl: fake.url });
  gateway = await listen(harness.gateway.fetch);
});

afterAll(async () => {
  await close(gateway);
  await close(fake);
});

function anthropicClient(apiKey: string) {
  return new Anthropic({
    baseURL: `${gateway.url}/anthropic`,
    apiKey,
    maxRetries: 0,
  });
}

function openaiClient(apiKey: string) {
  return new OpenAI({
    baseURL: `${gateway.url}/openai/v1`,
    apiKey,
    maxRetries: 0,
  });
}

async function anthropicText(client: Anthropic): Promise<string> {
  const stream = await client.messages.create({
    model: "claude-standard",
    max_tokens: 16,
    stream: true,
    messages: [{ role: "user", content: "hi" }],
  });
  let text = "";
  for await (const event of stream) {
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      text += event.delta.text;
    }
  }
  return text;
}

async function openaiText(client: OpenAI): Promise<string> {
  const stream = await client.chat.completions.create({
    model: "gpt-standard",
    stream: true,
    messages: [{ role: "user", content: "hi" }],
  });
  let text = "";
  for await (const chunk of stream)
    text += chunk.choices[0]?.delta.content ?? "";
  return text;
}

describe("real SDKs through the gateway", () => {
  it("streams an Anthropic call and records usage", async () => {
    const before = await harness.usageOf("ann");
    expect(await anthropicText(anthropicClient(KEYS.ann))).toBe(
      "Hello from fake",
    );
    await harness.settled();
    const after = await harness.usageOf("ann");
    expect(after.input - before.input).toBe(FAKE_USAGE.input);
    expect(after.output - before.output).toBe(FAKE_USAGE.output);
  });

  it("streams an OpenAI call and records usage", async () => {
    const before = await harness.usageOf("ann");
    expect(await openaiText(openaiClient(KEYS.ann))).toBe("Hello from fake");
    await harness.settled();
    const after = await harness.usageOf("ann");
    expect(after.input - before.input).toBe(FAKE_USAGE.input);
    expect(after.output - before.output).toBe(FAKE_USAGE.output);
  });

  it("rejects the next Anthropic call with a 429 once the limit is hit", async () => {
    const client = anthropicClient(KEYS.limited);
    await anthropicText(client);
    await harness.settled();
    await expect(anthropicText(client)).rejects.toMatchObject({
      status: 429,
      constructor: Anthropic.RateLimitError,
    });
  });

  it("rejects the next OpenAI call with a 429 once the limit is hit", async () => {
    const client = openaiClient(KEYS.limitedOpenai);
    await openaiText(client);
    await harness.settled();
    await expect(openaiText(client)).rejects.toBeInstanceOf(
      OpenAI.RateLimitError,
    );
  });
});
