import { type DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import type { ApiKeyRecord, Caller, ModelAlias } from "@gateway/core";
import type { TableNames } from "./tables.js";

export interface AdminWrites {
  putCaller(caller: Caller): Promise<void>;
  putKey(key: ApiKeyRecord): Promise<void>;
  putAlias(alias: ModelAlias): Promise<void>;
}

export type StoreConfig = {
  readonly client: DynamoDBDocumentClient;
  readonly names: TableNames;
};

export function createAdminWrites({ client, names }: StoreConfig): AdminWrites {
  const put = async (tableName: string, item: object): Promise<void> => {
    await client.send(
      new PutCommand({ TableName: tableName, Item: { ...item } }),
    );
  };
  return {
    putCaller: (caller) => put(names.callers, caller),
    putKey: (key) => put(names.keys, key),
    putAlias: (alias) => put(names.models, alias),
  };
}
