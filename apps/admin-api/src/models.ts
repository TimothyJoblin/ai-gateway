import {
  type AliasChange,
  type AliasId,
  aliasId,
  type Connection,
  type ConnectionId,
  detachAlias,
  type ModelAlias,
  moveGrants,
  transitionAlias,
} from "@gateway/core";
import { Hono } from "hono";
import {
  ApiError,
  moveRejected,
  notFound,
  transitionRejected,
} from "./errors.js";
import { parseBody } from "./request.js";
import type { ModelsResponse, MoveResponse } from "./responses.js";
import { type AliasPatch, aliasPatch, grantMove, newAlias } from "./schemas.js";
import type { AdminDeps } from "./store.js";

function pathAlias(raw: string): AliasId {
  try {
    return aliasId(raw);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw notFound("Model alias");
  }
}

export function modelRoutes({ store }: AdminDeps): Hono {
  const routes = new Hono();

  const namedConnection = async (id: ConnectionId): Promise<Connection> => {
    const connection = await store.getConnection(id);
    if (connection === undefined) {
      throw new ApiError(
        400,
        "unknown_connection",
        "connectionId names no upstream key",
      );
    }
    return connection;
  };

  const toChange = async (patch: AliasPatch): Promise<AliasChange> => {
    if (patch.type !== "repoint") return patch;
    const { type, upstreamModel, connectionId } = patch;
    if (connectionId === undefined) return { type, upstreamModel };
    const connection =
      connectionId === null ? null : await namedConnection(connectionId);
    return { type, upstreamModel, connection };
  };

  routes.get("/", async (c) => {
    const models = await store.listAliases();
    return c.json({
      models: models.sort((a, b) => a.id.localeCompare(b.id)),
    } satisfies ModelsResponse);
  });

  routes.post("/", async (c) => {
    const input = await parseBody(c, newAlias);
    // A put would silently revive a retired alias.
    if ((await store.getAlias(input.id)) !== undefined) {
      throw new ApiError(409, "alias_exists", `${input.id} already exists`);
    }
    const alias: ModelAlias =
      "connectionId" in input
        ? {
            ...input,
            provider: (await namedConnection(input.connectionId)).provider,
            status: "active",
          }
        : { ...input, status: "active" };
    await store.putAlias(alias);
    return c.json(alias, 201);
  });

  routes.patch("/:id", async (c) => {
    const id = pathAlias(c.req.param("id"));
    const patch = await parseBody(c, aliasPatch);
    const aliases = await store.listAliases();
    const alias = aliases.find((a) => a.id === id);
    if (alias === undefined) throw notFound("Model alias");
    const change = await toChange(patch);
    const result = transitionAlias(alias, change, aliases);
    if (!result.ok) throw transitionRejected(result.error);
    await store.putAlias(result.value);
    return c.json(result.value);
  });

  routes.delete("/:id", async (c) => {
    const id = pathAlias(c.req.param("id"));
    const [callers, aliases] = await Promise.all([
      store.listCallers(),
      store.listAliases(),
    ]);
    const alias = aliases.find((a) => a.id === id);
    if (alias === undefined) throw notFound("Model alias");
    if (alias.status !== "retired") {
      throw new ApiError(
        409,
        "not_retired",
        "Retire the model alias before deleting it",
      );
    }
    const changed = detachAlias(alias, callers, aliases);
    // The alias goes last, so a retry after a failure finishes the job.
    for (const caller of changed.callers) await store.putCaller(caller);
    for (const other of changed.aliases) await store.putAlias(other);
    await store.deleteAlias(id);
    return c.json(alias);
  });

  routes.post("/:from/move", async (c) => {
    const from = pathAlias(c.req.param("from"));
    const { to } = await parseBody(c, grantMove);
    const [callers, aliases] = await Promise.all([
      store.listCallers(),
      store.listAliases(),
    ]);
    const result = moveGrants(callers, from, to, aliases);
    if (!result.ok) throw moveRejected(result.error);
    // One put per caller. A failure partway is finished by sending it again.
    for (const caller of result.value) await store.putCaller(caller);
    return c.json({ moved: result.value.length } satisfies MoveResponse);
  });

  return routes;
}
