import {
  type AliasId,
  type ApiKeyRecord,
  type Caller,
  type CallerId,
  callerId,
  generateApiKey,
  newCallerId,
  resetAt,
  usagePeriodKey,
} from "@gateway/core";
import { Hono } from "hono";
import { invalidRequest, notFound } from "./errors.js";
import { parse, parseBody } from "./request.js";
import type {
  CallersResponse,
  CreatedKeyResponse,
  KeysResponse,
  KeyView,
  UsageResponse,
} from "./responses.js";
import { callerPatch, newCaller, usageQuery } from "./schemas.js";
import type { AdminDeps } from "./store.js";

function keyView({ prefix, createdAt, revokedAt }: ApiKeyRecord): KeyView {
  return {
    prefix,
    createdAt,
    ...(revokedAt === undefined ? {} : { revokedAt }),
  };
}

export function callerRoutes({ store, now }: AdminDeps): Hono {
  const routes = new Hono();

  const find = async (raw: string): Promise<Caller> => {
    let id: CallerId;
    try {
      id = callerId(raw);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw notFound("Caller");
    }
    const caller = await store.getCaller(id);
    if (caller === undefined) throw notFound("Caller");
    return caller;
  };

  const requireAliases = async (grants: readonly AliasId[]) => {
    const known = new Set((await store.listAliases()).map((a) => a.id));
    const unknown = grants.filter((grant) => !known.has(grant));
    if (unknown.length > 0) {
      throw invalidRequest(`Unknown model alias: ${unknown.join(", ")}`);
    }
  };

  routes.get("/", async (c) => {
    const callers = await store.listCallers();
    return c.json({
      callers: callers.sort((a, b) => a.id.localeCompare(b.id)),
    } satisfies CallersResponse);
  });

  routes.post("/", async (c) => {
    const input = await parseBody(c, newCaller);
    await requireAliases(input.grants);
    if (input.kind === "app") {
      const owner = await store.getCaller(input.ownerId);
      if (owner?.kind !== "person") {
        throw invalidRequest("ownerId must name a person");
      }
    }
    const caller: Caller = {
      ...input,
      id: newCallerId(input.name),
      status: "active",
    };
    await store.putCaller(caller);
    return c.json(caller, 201);
  });

  routes.patch("/:id", async (c) => {
    const caller = await find(c.req.param("id"));
    const patch = await parseBody(c, callerPatch);
    if (patch.grants !== undefined) await requireAliases(patch.grants);
    const updated: Caller = { ...caller, ...patch };
    await store.putCaller(updated);
    return c.json(updated);
  });

  routes.get("/:id/keys", async (c) => {
    const caller = await find(c.req.param("id"));
    const keys = await store.listKeys(caller.id);
    keys.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return c.json({ keys: keys.map(keyView) } satisfies KeysResponse);
  });

  routes.post("/:id/keys", async (c) => {
    const caller = await find(c.req.param("id"));
    const { raw, hash, prefix } = generateApiKey();
    await store.putKey({
      hash,
      callerId: caller.id,
      prefix,
      createdAt: now().toISOString(),
    });
    // The only time the key leaves the function.
    c.header("cache-control", "no-store");
    return c.json({ key: raw, prefix } satisfies CreatedKeyResponse, 201);
  });

  routes.delete("/:id/keys/:prefix", async (c) => {
    const caller = await find(c.req.param("id"));
    const prefix = c.req.param("prefix");
    const matches = (await store.listKeys(caller.id)).filter(
      (key) => key.prefix === prefix,
    );
    const [first] = matches;
    if (first === undefined) throw notFound("Key");
    const at = now();
    for (const key of matches) await store.revokeKey(key.hash, at);
    return c.json(
      keyView({ ...first, revokedAt: first.revokedAt ?? at.toISOString() }),
    );
  });

  routes.get("/:id/usage", async (c) => {
    const caller = await find(c.req.param("id"));
    const at = now();
    const { period } = parse(usageQuery, c.req.query());
    const periodKey = period ?? usagePeriodKey(caller, at);
    const { input, output } = await store.getUsage(caller.id, periodKey);
    const { limit } = caller;
    return c.json({
      periodKey,
      input,
      output,
      limit,
      resetAt: limit === null ? null : resetAt(limit.period, at).toISOString(),
    } satisfies UsageResponse);
  });

  return routes;
}
