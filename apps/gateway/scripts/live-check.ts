// Checks a deployed gateway with the real Anthropic SDK, then measures the
// time to first token it adds over calling Anthropic directly.
//
//   GATEWAY_URL=https://xxxx.cloudfront.net GATEWAY_KEY=gw_... \
//   ANTHROPIC_DIRECT_KEY=sk-ant-... DIRECT_MODEL=claude-haiku-5-5 \
//   tsx apps/gateway/scripts/live-check.ts
import Anthropic from "@anthropic-ai/sdk";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable ${name}`);
  return value;
}

const gatewayUrl = env("GATEWAY_URL").replace(/\/$/, "");
const alias = process.env.GATEWAY_MODEL ?? "claude-standard";
const directModel = env("DIRECT_MODEL");
const rounds = Number(process.env.ROUNDS ?? "30");

const viaGateway = new Anthropic({
  baseURL: `${gatewayUrl}/anthropic`,
  apiKey: env("GATEWAY_KEY"),
  maxRetries: 0,
});
const direct = new Anthropic({
  apiKey: env("ANTHROPIC_DIRECT_KEY"),
  maxRetries: 0,
});

const prompt = "Reply with the single word: ok";

async function firstTokenMs(client: Anthropic, model: string): Promise<number> {
  const start = performance.now();
  let first: number | undefined;
  const stream = client.messages.stream({
    model,
    max_tokens: 16,
    messages: [{ role: "user", content: prompt }],
  });
  stream.on("text", () => {
    first ??= performance.now() - start;
  });
  await stream.finalMessage();
  if (first === undefined) throw new Error("the stream sent no text");
  return first;
}

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? Number.NaN;
}

function summary(samples: readonly number[]): string {
  const sorted = [...samples].sort((a, b) => a - b);
  const f = (n: number) => n.toFixed(0).padStart(5);
  return `p50 ${f(percentile(sorted, 0.5))} ms  p95 ${f(percentile(sorted, 0.95))} ms  min ${f(sorted[0] ?? Number.NaN)} ms  max ${f(sorted.at(-1) ?? Number.NaN)} ms`;
}

// 1. A non-streaming call and a streaming call through the gateway.
const reply = await viaGateway.messages.create({
  model: alias,
  max_tokens: 16,
  messages: [{ role: "user", content: prompt }],
});
console.log(
  `sdk create: model ${reply.model}, usage ${reply.usage.input_tokens}/${reply.usage.output_tokens}`,
);
const streamed = await viaGateway.messages
  .stream({
    model: alias,
    max_tokens: 16,
    messages: [{ role: "user", content: prompt }],
  })
  .finalMessage();
console.log(
  `sdk stream: model ${streamed.model}, usage ${streamed.usage.input_tokens}/${streamed.usage.output_tokens}`,
);

// 2. Warm both paths, then interleave so drift hits both sides equally.
await firstTokenMs(direct, directModel);
await firstTokenMs(viaGateway, alias);
const gatewayMs: number[] = [];
const directMs: number[] = [];
for (let i = 0; i < rounds; i++) {
  const gatewayFirst = i % 2 === 0;
  if (gatewayFirst) gatewayMs.push(await firstTokenMs(viaGateway, alias));
  directMs.push(await firstTokenMs(direct, directModel));
  if (!gatewayFirst) gatewayMs.push(await firstTokenMs(viaGateway, alias));
}
const added = gatewayMs.map((g, i) => g - (directMs[i] ?? Number.NaN));

console.log(`rounds:  ${rounds}`);
console.log(`direct:  ${summary(directMs)}`);
console.log(`gateway: ${summary(gatewayMs)}`);
console.log(`added:   ${summary(added)}`);
