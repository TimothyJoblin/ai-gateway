import type { Usage } from "@gateway/core";
import { describe, expect, it } from "vitest";
import { usageTap } from "./stream.js";

const encoder = new TextEncoder();

async function run(
  provider: "anthropic" | "openai",
  chunks: Uint8Array[],
): Promise<{ out: Uint8Array; usage: Usage | undefined; ends: number }> {
  let usage: Usage | undefined;
  let ends = 0;
  const tap = usageTap(provider, async (u) => {
    usage = u;
    ends += 1;
  });
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      for (const chunk of chunks) c.enqueue(chunk);
      c.close();
    },
  });
  const out = new Uint8Array(
    await new Response(source.pipeThrough(tap)).arrayBuffer(),
  );
  return { out, usage, ends };
}

const start = `data: ${JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 11, output_tokens: 1 } } })}\n\n`;
const delta = `data: ${JSON.stringify({ type: "message_delta", usage: { output_tokens: 7 } })}\n\n`;

describe("usageTap", () => {
  it("passes bytes through unchanged and reports usage once", async () => {
    const chunks = [encoder.encode(start), encoder.encode(delta)];
    const { out, usage, ends } = await run("anthropic", chunks);
    expect(new TextDecoder().decode(out)).toBe(start + delta);
    expect(usage).toEqual({ input: 11, output: 7 });
    expect(ends).toBe(1);
  });

  it("counts usage when a data line is split across chunks", async () => {
    const all = encoder.encode(start + delta);
    for (let cut = 1; cut < all.length; cut += 7) {
      const { out, usage } = await run("anthropic", [
        all.slice(0, cut),
        all.slice(cut),
      ]);
      expect(out).toEqual(all);
      expect(usage).toEqual({ input: 11, output: 7 });
    }
  });

  it("handles a final line without a newline and CRLF endings", async () => {
    const text = `${start.replace(/\n/g, "\r\n")}${delta.trimEnd()}`;
    const { usage } = await run("anthropic", [encoder.encode(text)]);
    expect(usage).toEqual({ input: 11, output: 7 });
  });

  it("ignores [DONE], comments and non-JSON data lines", async () => {
    const usageChunk = `data: ${JSON.stringify({ usage: { prompt_tokens: 11, completion_tokens: 7 } })}\n\n`;
    const text = `: keep-alive\ndata: not json\n\n${usageChunk}data: [DONE]\n\n`;
    const { out, usage } = await run("openai", [encoder.encode(text)]);
    expect(new TextDecoder().decode(out)).toBe(text);
    expect(usage).toEqual({ input: 11, output: 7 });
  });

  it("survives a multi-byte character split between chunks", async () => {
    const text = `data: {"x":"é"}\n\n${start}${delta}`;
    const all = encoder.encode(text);
    const cut = all.indexOf(0xc3) + 1;
    const { out, usage } = await run("anthropic", [
      all.slice(0, cut),
      all.slice(cut),
    ]);
    expect(out).toEqual(all);
    expect(usage).toEqual({ input: 11, output: 7 });
  });
});
