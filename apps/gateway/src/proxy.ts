import {
  authorize,
  type ConnectionId,
  checkKey,
  emptyUsage,
  type GatewayStore,
  hashApiKey,
  type ModelAlias,
  type PeriodKey,
  type Provider,
  type Usage,
  usageFromResponse,
  usagePeriodKey,
} from "@gateway/core";
import type { Context } from "hono";
import { gatewayKeyFrom } from "./auth.js";
import {
  badRequest,
  connectionUnavailable,
  denyError,
  errorResponse,
  type GatewayError,
  providerNotConfigured,
  upstreamUnavailable,
} from "./errors.js";
import type { GatewayLog } from "./log.js";
import {
  type JsonObject,
  type ProviderConfig,
  providerSpecs,
  type UpstreamConfig,
} from "./providers.js";
import { meterUsage } from "./stream.js";

export type GatewayDeps = {
  readonly store: GatewayStore;
  /** The keys named at deploy time, for aliases without a connection. */
  readonly providers: ProviderConfig;
  readonly connectionUpstream: (
    id: ConnectionId,
  ) => Promise<UpstreamConfig | undefined>;
  readonly now: () => Date;
  readonly log: (line: GatewayLog) => void;
  readonly waitUntil: (done: Promise<void>) => void;
  readonly fetch?: typeof globalThis.fetch;
  /** When set, every route requires it in the `x-origin-secret` header. */
  readonly originSecret?: string;
};

type ParsedBody = { readonly model: string; readonly fields: JsonObject };

const DROPPED_RESPONSE_HEADERS = [
  "content-length",
  "content-encoding",
  "transfer-encoding",
  "connection",
];

function parseBody(text: string): ParsedBody | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return undefined;
  }
  const fields = json as JsonObject;
  return typeof fields.model === "string"
    ? { model: fields.model, fields }
    : undefined;
}

function upstreamHeaders(upstream: Response, extra: Headers): Headers {
  const headers = new Headers(upstream.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) headers.delete(name);
  for (const [name, value] of extra) headers.set(name, value);
  return headers;
}

export function proxyHandler(deps: GatewayDeps, provider: Provider) {
  const spec = providerSpecs[provider];
  const doFetch = deps.fetch ?? globalThis.fetch;

  return async (c: Context): Promise<Response> => {
    const started = performance.now();
    const request = c.req.raw;

    const record = (
      status: number,
      who: {
        callerId?: string;
        alias?: string;
        upstreamModel?: string;
      },
      usage: Usage = emptyUsage,
      usageError = false,
    ) =>
      deps.log({
        callerId: who.callerId ?? null,
        alias: who.alias ?? null,
        upstreamModel: who.upstreamModel ?? null,
        status,
        input: usage.input,
        output: usage.output,
        ms: Math.round(performance.now() - started),
        ...(usageError ? { usageError: true } : {}),
      });

    const fail = (
      error: GatewayError,
      who: Parameters<typeof record>[1] = {},
    ) => {
      record(error.status, who);
      return errorResponse(provider, error);
    };

    const noContext = {
      aliasProvider: undefined,
      replacedBy: undefined,
      retryAfterSeconds: undefined,
    };

    const rawKey = gatewayKeyFrom(request.headers);
    const keyRecord =
      rawKey === undefined
        ? undefined
        : await deps.store.getKey(hashApiKey(rawKey));
    const keyCheck = checkKey(keyRecord);
    if (!keyCheck.ok) {
      return fail(denyError(keyCheck.error, { model: "", ...noContext }));
    }

    const parsed = parseBody(await request.text());
    if (parsed === undefined) {
      return fail(
        badRequest("Request body must be a JSON object with a string model"),
      );
    }

    const caller = await deps.store.getCaller(keyCheck.value);
    if (caller === undefined) {
      return fail(denyError("bad_key", { model: "", ...noContext }));
    }

    const now = deps.now();
    const alias: ModelAlias | undefined = await deps.store.getAlias(
      parsed.model,
    );
    const period: PeriodKey = usagePeriodKey(caller, now);
    const used = await deps.store.getUsage(caller.id, period);
    const decision = authorize({
      caller,
      alias,
      requestedModel: parsed.model,
      endpoint: provider,
      usage: used,
      now,
    });

    const who = {
      callerId: caller.id,
      ...(alias === undefined ? {} : { alias: alias.id }),
    };

    if (!decision.ok) {
      return fail(
        denyError(decision.reason, {
          model: parsed.model,
          aliasProvider: alias?.provider,
          replacedBy: decision.replacedBy,
          retryAfterSeconds:
            decision.resetAt === undefined
              ? undefined
              : Math.max(
                  1,
                  Math.ceil(
                    (decision.resetAt.getTime() - now.getTime()) / 1000,
                  ),
                ),
        }),
        who,
      );
    }

    const logged = { ...who, upstreamModel: decision.upstreamModel };
    const { connectionId } = decision;
    const config =
      connectionId === undefined
        ? deps.providers[provider]
        : await deps.connectionUpstream(connectionId);
    if (config === undefined) {
      return fail(
        connectionId === undefined
          ? providerNotConfigured(provider)
          : connectionUnavailable(),
        logged,
      );
    }
    const streaming = parsed.fields.stream === true;

    const headers = new Headers({ "content-type": "application/json" });
    for (const name of spec.forwardedHeaders) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    for (const [name, value] of Object.entries(
      spec.authHeaders(config.apiKey),
    )) {
      headers.set(name, value);
    }

    const body = JSON.stringify(
      spec.prepareBody({ ...parsed.fields, model: decision.upstreamModel }),
    );

    let upstream: Response;
    try {
      upstream = await doFetch(
        `${config.baseUrl.replace(/\/$/, "")}${spec.upstreamPath}`,
        // Following a redirect would hand `x-api-key` to another host.
        { method: "POST", headers, body, redirect: "manual" },
      );
    } catch {
      return fail(upstreamUnavailable(), logged);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel();
      return fail(upstreamUnavailable(), logged);
    }

    const extra = new Headers();
    if (decision.deprecated) {
      extra.set("x-gateway-deprecated", "true");
    }

    const settle = async (usage: Usage) => {
      let usageError = false;
      try {
        await deps.store.addUsage(caller.id, decision.periodKey, usage);
      } catch {
        usageError = true;
      }
      record(upstream.status, logged, usage, usageError);
    };

    if (!upstream.ok) {
      record(upstream.status, logged);
      // A provider's error may quote the key it was sent.
      const reply = await upstream.text();
      return new Response(reply.replaceAll(config.apiKey, "[redacted]"), {
        status: upstream.status,
        headers: upstreamHeaders(upstream, extra),
      });
    }

    if (streaming && upstream.body !== null) {
      const [client, meter] = upstream.body.tee();
      deps.waitUntil(meterUsage(provider, meter).then(settle));
      return new Response(client, {
        status: upstream.status,
        headers: upstreamHeaders(upstream, extra),
      });
    }

    const text = await upstream.text();
    let usage: Usage = emptyUsage;
    try {
      usage = usageFromResponse(provider, JSON.parse(text));
    } catch {
      usage = emptyUsage;
    }
    await settle(usage);
    return new Response(text, {
      status: upstream.status,
      headers: upstreamHeaders(upstream, extra),
    });
  };
}
