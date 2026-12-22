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

export async function meterUsage(
  provider: Provider,
  body: ReadableStream<Uint8Array>,
): Promise<Usage> {
  const decoder = new TextDecoder();
  let usage: Usage = emptyUsage;
  let pending = "";

  const readLine = (line: string) => {
    const event = parseDataLine(line.replace(/\r$/, ""));
    if (event !== undefined) usage = reduceStreamEvent(provider, usage, event);
  };

  try {
    for await (const chunk of body) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) readLine(line);
    }
    pending += decoder.decode();
    readLine(pending);
  } catch {
    return usage;
  }
  return usage;
}
