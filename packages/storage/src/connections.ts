import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  paginateScan,
} from "@aws-sdk/lib-dynamodb";
import type { Connection, ConnectionId } from "@gateway/core";
import type { StoreConfig } from "./admin-writes.js";
import { parseConnection } from "./parse.js";
import { tables } from "./tables.js";

/** Environment variable holding the SSM path that upstream keys live under. */
export const CONNECTION_KEY_PREFIX_ENV = "CONNECTION_KEY_PREFIX";

/** The SSM parameter holding one connection's key. */
export function connectionKeyName(prefix: string, id: ConnectionId): string {
  return `${prefix}/${id}`;
}

export interface ConnectionStore {
  listConnections(): Promise<Connection[]>;
  getConnection(id: ConnectionId): Promise<Connection | undefined>;
  putConnection(connection: Connection): Promise<void>;
  deleteConnection(id: ConnectionId): Promise<void>;
}

export function createConnectionStore({
  client,
  names,
}: StoreConfig): ConnectionStore {
  const key = (id: ConnectionId) => ({ [tables.connections.pk]: id });
  return {
    async listConnections() {
      const rows: Connection[] = [];
      const pages = paginateScan(
        { client },
        { TableName: names.connections, ConsistentRead: true },
      );
      for await (const page of pages) {
        for (const item of page.Items ?? []) {
          rows.push(parseConnection(item, String(item[tables.connections.pk])));
        }
      }
      return rows;
    },
    async getConnection(id) {
      const { Item } = await client.send(
        new GetCommand({
          TableName: names.connections,
          Key: key(id),
          ConsistentRead: true,
        }),
      );
      return Item === undefined ? undefined : parseConnection(Item, id);
    },
    async putConnection(connection) {
      await client.send(
        new PutCommand({
          TableName: names.connections,
          Item: { ...connection },
        }),
      );
    },
    async deleteConnection(id) {
      await client.send(
        new DeleteCommand({ TableName: names.connections, Key: key(id) }),
      );
    },
  };
}
