// Drives a deployed admin API and gateway end to end: creates a caller and a
// key, calls the gateway, repoints the model and retires another one. It
// leaves its model aliases behind, with the caller suspended and the key
// revoked.
//
//   ADMIN_API_URL=... GATEWAY_URL=... USER_POOL_CLIENT_ID=... \
//   ADMIN_USERNAME=... ADMIN_PASSWORD=... \
//   tsx apps/admin-api/scripts/live-check.ts
//
// Optional: AWS_REGION, MODEL_A, MODEL_B.
import { randomBytes } from "node:crypto";
import Anthropic, { APIError } from "@anthropic-ai/sdk";
import { z } from "zod";
import { accessToken, apiClient, check, env, step } from "./support.js";

const adminUrl = env("ADMIN_API_URL");
const gatewayUrl = env("GATEWAY_URL").replace(/\/$/, "");
const clientId = env("USER_POOL_CLIENT_ID");
const username = env("ADMIN_USERNAME");
const password = env("ADMIN_PASSWORD");
const region = env("AWS_REGION", "ap-southeast-2");
const modelA = env("MODEL_A", "claude-haiku-5-5");
const modelB = env("MODEL_B", "claude-sonnet-5-5");
if (modelA === modelB) throw new Error("MODEL_A and MODEL_B must differ");

const token = await step("sign in with USER_PASSWORD_AUTH", () =>
  accessToken(region, clientId, username, password),
);
const { call: admin } = apiClient(adminUrl, token);

const anything = z.unknown();
const withId = z.object({ id: z.string() });

const run = randomBytes(3).toString("hex");
const alias = `live-${run}`;
const oldAlias = `live-old-${run}`;

const ownerId = await step("find the admin's own caller", async () => {
  const claims = Buffer.from(token.split(".")[1] ?? "", "base64url");
  const { sub } = z.object({ sub: z.string() }).parse(JSON.parse(`${claims}`));
  const { callers } = await admin(
    z.object({
      callers: z.array(
        z.object({ id: z.string(), cognitoSub: z.string().optional() }),
      ),
    }),
    "GET",
    "/callers",
  );
  const own = callers.find((caller) => caller.cognitoSub === sub);
  check(own !== undefined, "no caller for this user: run create-admin first");
  return own.id;
});

await step(`create model aliases ${alias} and ${oldAlias}`, async () => {
  for (const id of [alias, oldAlias]) {
    await admin(anything, "POST", "/models", {
      id,
      provider: "anthropic",
      upstreamModel: modelA,
    });
  }
});

const caller = await step("create an app caller", () =>
  admin(withId, "POST", "/callers", {
    kind: "app",
    name: `Live check ${run}`,
    ownerId,
    grants: [alias],
    limit: { tokens: 10_000, period: "day" },
  }),
);

let keyPrefix: string | undefined;
try {
  const { key, prefix } = await step("create a key", () =>
    admin(
      z.object({ key: z.string(), prefix: z.string() }),
      "POST",
      `/callers/${caller.id}/keys`,
    ),
  );
  keyPrefix = prefix;

  const gateway = new Anthropic({
    baseURL: `${gatewayUrl}/anthropic`,
    apiKey: key,
    maxRetries: 0,
  });
  const ask = (model: string) =>
    gateway.messages.create({
      model,
      max_tokens: 16,
      messages: [{ role: "user", content: "Reply with the single word: ok" }],
    });

  let spent = { input: 0, output: 0 };
  const answersFrom = async (upstream: string) => {
    const reply = await ask(alias);
    spent = {
      input: spent.input + reply.usage.input_tokens,
      output: spent.output + reply.usage.output_tokens,
    };
    // Providers may answer with a dated name, such as model-20260101.
    check(
      reply.model === upstream ||
        reply.model.replace(/-\d{8}$/, "") === upstream,
      `the reply came from ${reply.model}, not ${upstream}`,
    );
  };

  await step(`the gateway answers from ${modelA}`, () => answersFrom(modelA));
  await step(`repoint ${alias} to ${modelB}`, () =>
    admin(anything, "PATCH", `/models/${alias}`, { upstreamModel: modelB }),
  );
  await step(`the gateway answers from ${modelB}`, () => answersFrom(modelB));

  await step(`retire ${oldAlias} in favour of ${alias}`, async () => {
    const path = `/models/${oldAlias}`;
    await admin(anything, "PATCH", path, { status: "deprecated" });
    await admin(anything, "PATCH", path, {
      status: "retired",
      replacedBy: alias,
    });
  });
  await step(`the gateway's error for ${oldAlias} names ${alias}`, async () => {
    const error = await ask(oldAlias).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    check(error instanceof APIError, "the call did not fail with an API error");
    check(
      error.message.includes(`use ${alias}`),
      `the error was: ${error.message}`,
    );
  });

  await step("the usage endpoint counts both replies", async () => {
    const usage = z.object({ input: z.number(), output: z.number() });
    // The gateway records usage just after it replies.
    for (let attempt = 0; ; attempt++) {
      const seen = await admin(usage, "GET", `/callers/${caller.id}/usage`);
      if (seen.input === spent.input && seen.output === spent.output) return;
      check(
        attempt < 10,
        `usage is ${seen.input}/${seen.output}, expected ${spent.input}/${spent.output}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  });
} finally {
  await step("revoke the key and suspend the caller", async () => {
    if (keyPrefix !== undefined) {
      await admin(
        anything,
        "DELETE",
        `/callers/${caller.id}/keys/${keyPrefix}`,
      );
    }
    await admin(anything, "PATCH", `/callers/${caller.id}`, {
      status: "suspended",
    });
  });
}
