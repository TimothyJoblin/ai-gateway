import {
  emptyUsage,
  type Provider,
  reduceStreamEvent,
  type Usage,
} from "@gateway/core";

const DATA_PREFIX = "data:";

function parseDataLine(line: string): unknown {
  if (!line.startsWith(DATA_PREFIX)) return undefined;
  const payload = line.slice(DATA_PREFIX.length).trim();
  if (payload === "[DONE]") return undefined;
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}

export function usageTap(
  provider: Provider,
  onEnd: (usage: Usage) => Promise<void>,
): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  let usage: Usage = emptyUsage;
  let pending = "";

  const readLine = (line: string) => {
    const event = parseDataLine(line.replace(/\r$/, ""));
    if (event !== undefined) usage = reduceStreamEvent(provider, usage, event);
  };

  return new TransformStream({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) readLine(line);
    },
    async flush() {
      pending += decoder.decode();
      readLine(pending);
      await onEnd(usage);
    },
  });
}
