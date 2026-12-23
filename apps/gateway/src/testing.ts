import {
  type ApiKeyRecord,
  type App,
  aliasId,
  type Caller,
  callerId,
  connectionId,
  hashApiKey,
  keyHash,
  type ModelAlias,
  type Usage,
  usagePeriodKey,
} from "@gateway/core";
import {
  createFakeProviderApp,
  FAKE_PROVIDER_KEY,
  type FakeRequest,
} from "@gateway/fake-provider";
import type { GatewayDeps } from "./app.js";
import { createGatewayApp } from "./app.js";
import { type GatewayLog, jsonLogger } from "./log.js";
import { createMemoryStore } from "./memory-store.js";

export const NOW = new Date("2026-12-22T10:00:00Z");

export const KEYS = {
  ann: "gw_ann",
  limited: "gw_limited",
  limitedOpenai: "gw_limited_openai",
  suspended: "gw_suspended",
  nogrant: "gw_nogrant",
  revoked: "gw_revoked",
} as const;

const claude = aliasId("claude-standard");
const gpt = aliasId("gpt-standard");

const base = {
  grants: [
    claude,
    gpt,
    aliasId("claude-old"),
    aliasId("claude-keyed"),
    aliasId("gpt-keyed"),
  ],
  limit: null,
  status: "active",
} as const;

function app(
  id: string,
  extra: Partial<Pick<App, "limit" | "status" | "grants">> = {},
): App {
  return {
    ...base,
    kind: "app",
    id: callerId(id),
    name: id,
    ownerId: callerId("owner"),
    ...extra,
  };
}

const callers: Caller[] = [
  app("ann"),
  app("limited", { limit: { tokens: 1, period: "day" } }),
  app("limitedOpenai", { limit: { tokens: 1, period: "day" } }),
  app("suspended", { status: "suspended" }),
  app("nogrant", { grants: [] }),
  app("revoked"),
];

const aliases: ModelAlias[] = [
  {
    id: claude,
    provider: "anthropic",
    upstreamModel: "claude-upstream-x",
    status: "active",
  },
  {
    id: gpt,
    provider: "openai",
    upstreamModel: "gpt-upstream-x",
    status: "active",
  },
  {
    id: aliasId("claude-keyed"),
    provider: "anthropic",
    upstreamModel: "claude-upstream-keyed",
    connectionId: connectionId("work-claude"),
    status: "active",
  },
  {
    id: aliasId("gpt-keyed"),
    provider: "openai",
    upstreamModel: "gpt-upstream-keyed",
    connectionId: connectionId("work-openai"),
    status: "active",
  },
  {
    id: aliasId("claude-old"),
    provider: "anthropic",
    upstreamModel: "claude-upstream-old",
    status: "deprecated",
  },
  {
    id: aliasId("claude-gone"),
    provider: "anthropic",
    upstreamModel: "claude-upstream-gone",
    status: "retired",
    replacedBy: claude,
  },
];

const keys: ApiKeyRecord[] = Object.entries(KEYS).map(([name, raw]) => ({
  hash: keyHash(hashApiKey(raw)),
  callerId: callerId(name),
  prefix: raw.slice(0, 6),
  createdAt: NOW.toISOString(),
  ...(name === "revoked" ? { revokedAt: NOW.toISOString() } : {}),
}));

export type Harness = ReturnType<typeof createHarness>;

export function createHarness(
  options: {
    fetch?: GatewayDeps["fetch"];
    upstreamUrl?: string;
    chunkDelayMs?: number;
    failAddUsage?: boolean;
    providers?: GatewayDeps["providers"];
    connectionUpstream?: GatewayDeps["connectionUpstream"];
    originSecret?: string;
  } = {},
) {
  const upstreamUrl = options.upstreamUrl ?? "http://fake";
  const store = createMemoryStore({ callers, aliases, keys });
  const upstream: FakeRequest[] = [];
  const logs: string[] = [];
  const pending: Promise<void>[] = [];
  const upstreamSignals: AbortSignal[] = [];
  const fake = createFakeProviderApp({
    onRequest: (r) => upstream.push(r),
    ...(options.chunkDelayMs === undefined
      ? {}
      : { chunkDelayMs: options.chunkDelayMs }),
  });
  const gateway = createGatewayApp({
    store: options.failAddUsage
      ? {
          ...store,
          addUsage: async () => {
            throw new Error("store down");
          },
        }
      : store,
    providers: options.providers ?? {
      anthropic: { baseUrl: upstreamUrl, apiKey: FAKE_PROVIDER_KEY },
      openai: { baseUrl: `${upstreamUrl}/v1`, apiKey: FAKE_PROVIDER_KEY },
    },
    connectionUpstream: options.connectionUpstream ?? (async () => undefined),
    ...(options.originSecret === undefined
      ? {}
      : { originSecret: options.originSecret }),
    now: () => NOW,
    log: jsonLogger((line) => logs.push(line)),
    waitUntil: (done) => pending.push(done),
    fetch:
      options.fetch ??
      (options.upstreamUrl === undefined ? undefined : globalThis.fetch) ??
      (async (input, init) => {
        if (init?.signal) upstreamSignals.push(init.signal);
        return fake.fetch(new Request(input, init));
      }),
  });

  const usageOf = async (name: keyof typeof KEYS) => {
    const caller = callers.find((c) => c.id === name);
    if (caller === undefined) throw new Error(name);
    return store.getUsage(caller.id, usagePeriodKey(caller, NOW));
  };

  const seedUsage = async (name: keyof typeof KEYS, usage: Usage) => {
    const caller = callers.find((c) => c.id === name);
    if (caller === undefined) throw new Error(name);
    await store.addUsage(caller.id, usagePeriodKey(caller, NOW), usage);
  };

  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = { "x-api-key": KEYS.ann },
    signal?: AbortSignal,
  ) => {
    const request = new Request(`http://gateway${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    if (signal !== undefined) {
      Object.defineProperty(request, "signal", { value: signal });
    }
    return gateway.fetch(request);
  };

  const parsedLogs = (): GatewayLog[] =>
    logs.map((l) => JSON.parse(l) as GatewayLog);

  const settled = async () => {
    await Promise.all(pending);
  };

  const upstreamAborted = () => upstreamSignals.some((s) => s.aborted);

  return {
    gateway,
    store,
    upstream,
    logs,
    parsedLogs,
    settled,
    upstreamAborted,
    usageOf,
    seedUsage,
    post,
  };
}

export const ANTHROPIC_PATH = "/anthropic/v1/messages";
export const OPENAI_PATH = "/openai/v1/chat/completions";
