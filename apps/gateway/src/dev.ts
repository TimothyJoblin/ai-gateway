import { readFileSync } from "node:fs";
import { callerId, generateApiKey } from "@gateway/core";
import { FAKE_PROVIDER_KEY } from "@gateway/fake-provider";
import { serve } from "@hono/node-server";
import { createGatewayApp } from "./app.js";
import { jsonLogger } from "./log.js";
import { createMemoryStore, seedSchema } from "./memory-store.js";
import { fromEnv } from "./providers.js";

const port = Number(process.env.PORT ?? 8787);
const fakeUrl = "http://localhost:8788";

const providers = fromEnv({
  ANTHROPIC_BASE_URL: fakeUrl,
  ANTHROPIC_API_KEY: FAKE_PROVIDER_KEY,
  OPENAI_BASE_URL: `${fakeUrl}/v1`,
  OPENAI_API_KEY: FAKE_PROVIDER_KEY,
  ...process.env,
});

const seed = seedSchema.parse(
  JSON.parse(
    readFileSync(new URL("../dev/seed.json", import.meta.url), "utf8"),
  ),
);
const devKey = generateApiKey();
const store = createMemoryStore({
  ...seed,
  keys: [
    {
      hash: devKey.hash,
      callerId: callerId("dev-app"),
      prefix: devKey.prefix,
      createdAt: new Date().toISOString(),
    },
  ],
});

const app = createGatewayApp({
  store,
  providers,
  // The seed has no connections: every alias uses the keys above.
  connectionUpstream: async () => undefined,
  now: () => new Date(),
  log: jsonLogger(),
  waitUntil: () => {},
});

serve({ fetch: app.fetch, port }, (info) => {
  const base = `http://localhost:${info.port}`;
  console.log(`gateway listening on ${base}`);
  console.log(`dev gateway key (shown once): ${devKey.raw}`);
  console.log("models: claude-standard (anthropic), gpt-standard (openai)");
  console.log("Anthropic SDK:");
  console.log(`  ANTHROPIC_BASE_URL=${base}/anthropic ANTHROPIC_API_KEY=<key>`);
  console.log("OpenAI SDK:");
  console.log(`  OPENAI_BASE_URL=${base}/openai/v1 OPENAI_API_KEY=<key>`);
});
