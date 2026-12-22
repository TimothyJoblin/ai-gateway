import { parseArgs } from "node:util";
import type { Provider } from "@gateway/core";
import { DEFAULT_REGION, GATEWAY_URL_OUTPUT } from "../lib/config.js";
import { seedGateway } from "../lib/seed.js";
import { readStack } from "./stack-outputs.js";

const { values } = parseArgs({
  options: {
    region: { type: "string", default: DEFAULT_REGION },
    provider: { type: "string", default: "anthropic" },
    model: { type: "string" },
  },
});

function parseProvider(value: string): Provider {
  if (value === "anthropic" || value === "openai") return value;
  throw new Error(`--provider must be anthropic or openai, not ${value}`);
}
const provider = parseProvider(values.provider);
const region = values.region;

const { output, store } = await readStack(region);
const gatewayUrl = output(GATEWAY_URL_OUTPUT);

const { rawKey, alias } = await seedGateway(store, {
  provider,
  ...(values.model === undefined ? {} : { upstreamModel: values.model }),
  now: new Date(),
});

console.log(`gateway key (shown once): ${rawKey}`);
console.log(`model: ${alias} (${provider})`);
console.log(
  provider === "anthropic"
    ? `ANTHROPIC_BASE_URL=${gatewayUrl}/anthropic ANTHROPIC_API_KEY=<key>`
    : `OPENAI_BASE_URL=${gatewayUrl}/openai/v1 OPENAI_API_KEY=<key>`,
);
