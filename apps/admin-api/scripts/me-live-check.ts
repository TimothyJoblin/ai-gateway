// Drives self-service end to end as a member of staff: reads `/me`, makes a
// key, calls the gateway with it, watches usage move, makes an app and its key,
// then tries to reach someone else. It revokes the keys it made. Its app stays
// and is used again, because staff cannot delete apps and may have only five.
//
//   ADMIN_API_URL=... GATEWAY_URL=... USER_POOL_CLIENT_ID=... \
//   STAFF_USERNAME=... STAFF_PASSWORD=... OTHER_CALLER_ID=... \
//   tsx apps/admin-api/scripts/me-live-check.ts
//
// The staff user needs a caller granted an Anthropic alias, which
// `create-user --caller --grant <alias>` sets up. OTHER_CALLER_ID is any
// caller that is not theirs, such as an admin's. Optional: AWS_REGION.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { accessToken, apiClient, check, env, step } from "./support.js";

const apiUrl = env("ADMIN_API_URL");
const gatewayUrl = env("GATEWAY_URL").replace(/\/$/, "");
const clientId = env("USER_POOL_CLIENT_ID");
const username = env("STAFF_USERNAME");
const password = env("STAFF_PASSWORD");
const otherCaller = env("OTHER_CALLER_ID");
const region = env("AWS_REGION", "ap-southeast-2");

const APP_NAME = "me-live-check";

const grant = z.object({
  id: z.string(),
  provider: z.string(),
  status: z.string(),
});
const usage = z.object({ input: z.number(), output: z.number() });
const me = z.object({ grants: z.array(grant), usage });
const app = z.object({ id: z.string(), name: z.string() });
const apps = z.object({ apps: z.array(app) });
const createdKey = z.object({ key: z.string(), prefix: z.string() });
const anything = z.unknown();

const token = await step("sign in as staff", () =>
  accessToken(region, clientId, username, password),
);
const { send, call } = apiClient(apiUrl, token);

const before = await step("read my access", () => call(me, "GET", "/me"));
const alias = before.grants.find(
  (g) => g.provider === "anthropic" && g.status !== "retired",
)?.id;
check(alias !== undefined, "this user has no usable Anthropic grant");

const revoke: string[] = [];
try {
  const mine = await step("create my key", () =>
    call(createdKey, "POST", "/me/keys"),
  );
  revoke.push(`/me/keys/${mine.prefix}`);

  const reply = await step(`call the gateway with it as ${alias}`, () =>
    new Anthropic({
      baseURL: `${gatewayUrl}/anthropic`,
      apiKey: mine.key,
      maxRetries: 0,
    }).messages.create({
      model: alias,
      max_tokens: 16,
      messages: [{ role: "user", content: "Reply with the single word: ok" }],
    }),
  );
  const spent = reply.usage.input_tokens + reply.usage.output_tokens;

  await step("my usage moves by what the reply used", async () => {
    const total = (u: z.infer<typeof usage>) => u.input + u.output;
    // The gateway records usage just after it replies.
    for (let attempt = 0; ; attempt++) {
      const now = await call(me, "GET", "/me");
      const moved = total(now.usage) - total(before.usage);
      if (moved >= spent) return;
      check(attempt < 10, `usage moved by ${moved}, expected ${spent}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  });

  const own = await step("find or create my app", async () => {
    const list = await call(apps, "GET", "/me/apps");
    return (
      list.apps.find((a) => a.name === APP_NAME) ??
      (await call(app, "POST", "/me/apps", {
        name: APP_NAME,
        grants: [alias],
      }))
    );
  });
  await step("create my app's key", async () => {
    const path = `/me/apps/${own.id}/keys`;
    const made = await call(createdKey, "POST", path);
    revoke.push(`${path}/${made.prefix}`);
  });

  const refused = async (path: string, status: number, method = "GET") => {
    const response = await send(method, path);
    check(
      response.status === status,
      `${method} ${path} answered ${response.status}, not ${status}`,
    );
  };
  await step("another caller's id is not found", async () => {
    const other = encodeURIComponent(otherCaller);
    await refused(`/me/apps/${other}/keys`, 404);
    await refused(`/me/apps/${other}/keys`, 404, "POST");
  });
  await step("admin routes refuse me", async () => {
    await refused("/callers", 403);
    await refused(`/callers/${encodeURIComponent(otherCaller)}/keys`, 403);
    await refused("/users", 403);
  });
} finally {
  await step("revoke the keys made here", async () => {
    for (const path of revoke) await call(anything, "DELETE", path);
  });
}
