import type { Provider, Usage } from "./types.js";

export const emptyUsage: Usage = { input: 0, output: 0 };

type Fields = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function child(parent: unknown, key: string): unknown {
  return isRecord(parent) ? parent[key] : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function sum(values: readonly unknown[]): number | undefined {
  let total: number | undefined;
  for (const value of values) {
    const n = count(value);
    if (n !== undefined) total = (total ?? 0) + n;
  }
  return total;
}

function anthropicInput(usage: unknown): number | undefined {
  return sum([
    child(usage, "input_tokens"),
    child(usage, "cache_creation_input_tokens"),
    child(usage, "cache_read_input_tokens"),
  ]);
}

function withCounts(
  acc: Usage,
  input: number | undefined,
  output: number | undefined,
): Usage {
  return { input: input ?? acc.input, output: output ?? acc.output };
}

function applyAnthropicUsage(acc: Usage, usage: unknown): Usage {
  return withCounts(
    acc,
    anthropicInput(usage),
    count(child(usage, "output_tokens")),
  );
}

function applyOpenAIUsage(acc: Usage, usage: unknown): Usage {
  return withCounts(
    acc,
    count(child(usage, "prompt_tokens")),
    count(child(usage, "completion_tokens")),
  );
}

export function usageFromResponse(provider: Provider, json: unknown): Usage {
  const usage = child(json, "usage");
  switch (provider) {
    case "anthropic":
      return applyAnthropicUsage(emptyUsage, usage);
    case "openai":
      return applyOpenAIUsage(emptyUsage, usage);
    default: {
      const _exhaustive: never = provider;
      return _exhaustive;
    }
  }
}

export function reduceStreamEvent(
  provider: Provider,
  acc: Usage,
  event: unknown,
): Usage {
  switch (provider) {
    case "anthropic":
      switch (child(event, "type")) {
        case "message_start":
          return withCounts(
            acc,
            anthropicInput(child(child(event, "message"), "usage")),
            undefined,
          );
        case "message_delta":
          return withCounts(
            acc,
            undefined,
            count(child(child(event, "usage"), "output_tokens")),
          );
        default:
          return acc;
      }
    case "openai":
      return applyOpenAIUsage(acc, child(event, "usage"));
    default: {
      const _exhaustive: never = provider;
      return _exhaustive;
    }
  }
}
