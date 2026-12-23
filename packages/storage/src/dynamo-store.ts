import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  aliasId,
  type CallerId,
  emptyUsage,
  type GatewayStore,
  type KeyHash,
  type PeriodKey,
} from "@gateway/core";
import { type AdminReads, createAdminReads } from "./admin-reads.js";
import {
  type AdminWrites,
  createAdminWrites,
  type StoreConfig,
} from "./admin-writes.js";
import { type ConnectionStore, createConnectionStore } from "./connections.js";
import { parseAlias, parseCaller, parseKey, parseUsage } from "./parse.js";
import { tables } from "./tables.js";

export type DynamoStoreConfig = StoreConfig;

export type DynamoStore = GatewayStore &
  AdminWrites &
  AdminReads &
  ConnectionStore;

export function createDynamoStore(config: DynamoStoreConfig): DynamoStore {
  const { client, names } = config;

  const getItem = async (
    tableName: string,
    key: Record<string, string>,
  ): Promise<unknown> => {
    const { Item } = await client.send(
      new GetCommand({ TableName: tableName, Key: key, ConsistentRead: true }),
    );
    return Item;
  };

  return {
    ...createAdminWrites(config),
    ...createAdminReads(config),
    ...createConnectionStore(config),

    async getKey(hash: KeyHash) {
      const item = await getItem(names.keys, { [tables.keys.pk]: hash });
      return item === undefined ? undefined : parseKey(item, hash);
    },

    async getCaller(id: CallerId) {
      const item = await getItem(names.callers, { [tables.callers.pk]: id });
      return item === undefined ? undefined : parseCaller(item, id);
    },

    async getAlias(id: string) {
      if (!isAliasId(id)) return undefined;
      const item = await getItem(names.models, { [tables.models.pk]: id });
      return item === undefined ? undefined : parseAlias(item, id);
    },

    async getUsage(id: CallerId, period: PeriodKey) {
      const item = await getItem(names.usage, {
        [tables.usage.pk]: id,
        [tables.usage.sk]: period,
      });
      return item === undefined
        ? emptyUsage
        : parseUsage(item, `${id}/${period}`);
    },

    async addUsage(id, period, usage) {
      await client.send(
        new UpdateCommand({
          TableName: names.usage,
          Key: { [tables.usage.pk]: id, [tables.usage.sk]: period },
          UpdateExpression: "ADD #input :i, #output :o",
          ExpressionAttributeNames: { "#input": "input", "#output": "output" },
          ExpressionAttributeValues: { ":i": usage.input, ":o": usage.output },
        }),
      );
    },
  };
}

function isAliasId(value: string): boolean {
  try {
    aliasId(value);
    return true;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}
