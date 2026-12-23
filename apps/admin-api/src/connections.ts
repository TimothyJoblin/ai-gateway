import {
  type Connection,
  type ConnectionId,
  connectionId,
  DEFAULT_BASE_URLS,
  newConnectionId,
} from "@gateway/core";
import { Hono } from "hono";
import { ApiError, notFound } from "./errors.js";
import { parseSecretBody } from "./request.js";
import type { ConnectionsResponse } from "./responses.js";
import { connectionPatch, newConnection } from "./schemas.js";
import type { AdminDeps } from "./store.js";

const HINT_LENGTH = 4;
/** A shorter key would give too much of itself away in its last characters. */
const HINTED_KEY_LENGTH = 12;

function keyHint(key: string): string {
  return key.length < HINTED_KEY_LENGTH ? "" : key.slice(-HINT_LENGTH);
}

export function connectionRoutes({
  store,
  connectionKeys,
  now,
}: AdminDeps): Hono {
  const routes = new Hono();

  const existing = async (raw: string): Promise<Connection> => {
    let id: ConnectionId;
    try {
      id = connectionId(raw);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw notFound("Upstream key");
    }
    const found = await store.getConnection(id);
    if (found === undefined) throw notFound("Upstream key");
    return found;
  };

  // The store's own error is dropped, because it may quote the key back.
  const saveKey = async (id: ConnectionId, key: string): Promise<void> => {
    try {
      await connectionKeys.put(id, key);
    } catch (error) {
      const kind = error instanceof Error ? error.name : "unknown error";
      throw new Error(`could not store the key of ${id}: ${kind}`);
    }
  };

  routes.get("/", async (c) => {
    const connections = await store.listConnections();
    return c.json({
      connections: connections.sort((a, b) => a.name.localeCompare(b.name)),
    } satisfies ConnectionsResponse);
  });

  routes.post("/", async (c) => {
    const { apiKey, ...input } = await parseSecretBody(c, newConnection);
    const connection: Connection = {
      id: newConnectionId(input.name),
      name: input.name,
      provider: input.provider,
      baseUrl: input.baseUrl ?? DEFAULT_BASE_URLS[input.provider],
      keyHint: keyHint(apiKey),
      createdAt: now().toISOString(),
    };
    // The key goes first, so a listed connection always has one.
    await saveKey(connection.id, apiKey);
    try {
      await store.putConnection(connection);
    } catch (error) {
      await connectionKeys.delete(connection.id);
      throw error;
    }
    return c.json(connection, 201);
  });

  routes.patch("/:id", async (c) => {
    const found = await existing(c.req.param("id"));
    const { apiKey } = await parseSecretBody(c, connectionPatch);
    await saveKey(found.id, apiKey);
    const connection = { ...found, keyHint: keyHint(apiKey) };
    await store.putConnection(connection);
    return c.json(connection);
  });

  routes.delete("/:id", async (c) => {
    const found = await existing(c.req.param("id"));
    const users = (await store.listAliases()).filter(
      (alias) => alias.status !== "retired" && alias.connectionId === found.id,
    );
    if (users.length > 0) {
      const names = users.map((alias) => alias.id).join(", ");
      throw new ApiError(
        409,
        "connection_in_use",
        `${found.name} is still used by ${names}`,
      );
    }
    // The row goes last, so a retry after a failure finishes the job.
    await connectionKeys.delete(found.id);
    await store.deleteConnection(found.id);
    return c.json(found);
  });

  return routes;
}
