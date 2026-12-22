import {
  type AliasId,
  type Caller,
  type CallerId,
  callerId,
  newCallerId,
} from "@gateway/core";
import { Hono } from "hono";
import { ApiError, invalidRequest, notFound } from "./errors.js";
import { createKey, listKeys, revokeKey } from "./keys.js";
import { parse, parseBody } from "./request.js";
import type { CallersResponse } from "./responses.js";
import { callerPatch, newCaller, usageQuery } from "./schemas.js";
import type { AdminDeps } from "./store.js";
import { usageOf } from "./usage.js";

export function callerRoutes(deps: AdminDeps): Hono {
  const { store } = deps;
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

  const requirePerson = async (ownerId: CallerId) => {
    const owner = await store.getCaller(ownerId);
    if (owner?.kind !== "person") {
      throw invalidRequest("ownerId must name a person");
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
    if (input.kind === "app") await requirePerson(input.ownerId);
    if (input.kind === "person") {
      // `/me` finds the person by this id, so there can be only one.
      const taken = (await store.listCallers()).some(
        (c) => c.kind === "person" && c.cognitoSub === input.cognitoSub,
      );
      if (taken) {
        throw new ApiError(
          409,
          "sub_taken",
          "That Cognito user already has a caller",
        );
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
    const { ownerId, ...patch } = await parseBody(c, callerPatch);
    if (patch.grants !== undefined) await requireAliases(patch.grants);
    let updated: Caller = { ...caller, ...patch };
    if (ownerId !== undefined) {
      if (updated.kind !== "app") {
        throw invalidRequest("Only an app has an owner");
      }
      await requirePerson(ownerId);
      updated = { ...updated, ownerId };
    }
    await store.putCaller(updated);
    return c.json(updated);
  });

  routes.get("/:id/keys", async (c) =>
    listKeys(c, deps, await find(c.req.param("id"))),
  );

  routes.post("/:id/keys", async (c) =>
    createKey(c, deps, await find(c.req.param("id"))),
  );

  routes.delete("/:id/keys/:prefix", async (c) =>
    revokeKey(c, deps, await find(c.req.param("id")), c.req.param("prefix")),
  );

  routes.get("/:id/usage", async (c) => {
    const caller = await find(c.req.param("id"));
    const { period } = parse(usageQuery, c.req.query());
    return c.json(await usageOf(deps, caller, period));
  });

  return routes;
}
