import { describe, expect, it } from "vitest";
import { meterUsage } from "./stream.js";

const encoder = new TextEncoder();

function source(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const chunk of chunks) c.enqueue(chunk);
      c.close();
    },
  });
}

const run = (provider: "anthropic" | "openai", chunks: Uint8Array[]) =>
  meterUsage(provider, source(chunks));

const start = `data: ${JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 11, output_tokens: 1 } } })}\n\n`;
const delta = `data: ${JSON.stringify({ type: "message_delta", usage: { output_tokens: 7 } })}\n\n`;

describe("meterUsage", () => {
  it("sums usage across the whole stream", async () => {
    const chunks = [encoder.encode(start), encoder.encode(delta)];
    expect(await run("anthropic", chunks)).toEqual({ input: 11, output: 7 });
  });

  it("counts usage when a data line is split across chunks", async () => {
    const all = encoder.encode(start + delta);
    for (let cut = 1; cut < all.length; cut += 7) {
      expect(
        await run("anthropic", [all.slice(0, cut), all.slice(cut)]),
      ).toEqual({ input: 11, output: 7 });
    }
  });

  it("handles a final line without a newline and CRLF endings", async () => {
    const text = `${start.replace(/\n/g, "\r\n")}${delta.trimEnd()}`;
    expect(await run("anthropic", [encoder.encode(text)])).toEqual({
      input: 11,
      output: 7,
    });
  });

  it("ignores [DONE], comments and non-JSON data lines", async () => {
    const usageChunk = `data: ${JSON.stringify({ usage: { prompt_tokens: 11, completion_tokens: 7 } })}\n\n`;
    const text = `: keep-alive\ndata: not json\n\n${usageChunk}data: [DONE]\n\n`;
    expect(await run("openai", [encoder.encode(text)])).toEqual({
      input: 11,
      output: 7,
    });
  });

  it("survives a multi-byte character split between chunks", async () => {
    const all = encoder.encode(`data: {"x":"é"}\n\n${start}${delta}`);
    const cut = all.indexOf(0xc3) + 1;
    expect(await run("anthropic", [all.slice(0, cut), all.slice(cut)])).toEqual(
      { input: 11, output: 7 },
    );
  });

  it("keeps what it counted when the upstream stream errors", async () => {
    let sent = false;
    const broken = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent) c.error(new Error("reset"));
        else c.enqueue(encoder.encode(start));
        sent = true;
      },
    });
    expect(await meterUsage("anthropic", broken)).toMatchObject({
      input: 11,
    });
  });

  it("reads to the end of a tee branch after the other branch is cancelled", async () => {
    let pulls = 0;
    const parts = [start, ": ping\n\n", delta];
    const upstream = new ReadableStream<Uint8Array>({
      pull(c) {
        const part = parts[pulls];
        pulls += 1;
        if (part === undefined) c.close();
        else c.enqueue(encoder.encode(part));
      },
    });
    const [client, meter] = upstream.tee();
    const reader = client.getReader();
    await reader.read();
    const cancelled = reader.cancel();
    expect(await meterUsage("anthropic", meter)).toEqual({
      input: 11,
      output: 7,
    });
    await cancelled;
    expect(pulls).toBe(parts.length + 1);
  });
});
