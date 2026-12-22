import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  emptyUsage,
  type Provider,
  reduceStreamEvent,
  type Usage,
  usageFromResponse,
} from "./index.js";

function fixture(name: string): unknown {
  const url = new URL(`./fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8"));
}

function reduceStream(provider: Provider, events: unknown): Usage {
  if (!Array.isArray(events)) throw new Error("fixture is not an array");
  return events.reduce<Usage>(
    (acc, event) => reduceStreamEvent(provider, acc, event),
    emptyUsage,
  );
}

describe.each([
  ["anthropic", "anthropic-stream", "anthropic-response", 175, 42],
  ["openai", "openai-stream", "openai-response", 31, 18],
] as const)("%s", (provider, streamName, responseName, input, output) => {
  const expected = { input, output };

  test("a non-stream response yields its totals", () => {
    expect(usageFromResponse(provider, fixture(responseName))).toEqual(
      expected,
    );
  });

  test("reducing the stream gives the same totals as the response", () => {
    const streamed = reduceStream(provider, fixture(streamName));
    expect(streamed).toEqual(expected);
    expect(streamed).toEqual(
      usageFromResponse(provider, fixture(responseName)),
    );
  });
});

describe("anthropic details", () => {
  test("message_start sums input and both cache token fields", () => {
    const event = {
      type: "message_start",
      message: {
        usage: {
          input_tokens: 1,
          cache_creation_input_tokens: 20,
          cache_read_input_tokens: 300,
        },
      },
    };
    expect(reduceStreamEvent("anthropic", emptyUsage, event)).toEqual({
      input: 321,
      output: 0,
    });
  });

  test("message_delta output is cumulative so the latest wins", () => {
    const delta = (n: number) => ({
      type: "message_delta",
      usage: { output_tokens: n },
    });
    const after = [delta(10), delta(25)].reduce<Usage>(
      (acc, e) => reduceStreamEvent("anthropic", acc, e),
      emptyUsage,
    );
    expect(after.output).toBe(25);
  });
});

const garbage: unknown[] = [
  null,
  undefined,
  "message_start",
  42,
  true,
  [],
  {},
  { type: "message_start" },
  { type: "message_start", message: null },
  { type: "message_start", message: { usage: "x" } },
  { type: "message_start", message: { usage: { input_tokens: -5 } } },
  { type: "message_start", message: { usage: { input_tokens: "10" } } },
  { type: "message_start", message: { usage: { input_tokens: Number.NaN } } },
  { type: "message_start", message: { usage: { input_tokens: 1.5 } } },
  { type: "message_delta", usage: { output_tokens: -1 } },
  { type: "message_delta", usage: { output_tokens: "7" } },
  { type: "message_delta", usage: { output_tokens: Number.POSITIVE_INFINITY } },
  { type: "message_delta" },
  { usage: null },
  { usage: { prompt_tokens: -1, completion_tokens: -2 } },
  { usage: { prompt_tokens: "3", completion_tokens: null } },
  { usage: { prompt_tokens: Number.NaN } },
  { usage: [] },
];

describe("garbage input", () => {
  const start: Usage = { input: 11, output: 22 };

  test.each(["anthropic", "openai"] as const)(
    "%s stream events leave totals unchanged and never throw",
    (provider) => {
      for (const event of garbage) {
        expect(reduceStreamEvent(provider, start, event)).toEqual(start);
      }
    },
  );

  test.each(["anthropic", "openai"] as const)(
    "%s responses with bad usage give empty usage and never throw",
    (provider) => {
      for (const json of garbage) {
        expect(usageFromResponse(provider, json)).toEqual(emptyUsage);
      }
    },
  );
});
