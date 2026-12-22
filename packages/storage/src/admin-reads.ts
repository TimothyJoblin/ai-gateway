import { paginateScan, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type {
  ApiKeyRecord,
  Caller,
  CallerId,
  KeyHash,
  ModelAlias,
} from "@gateway/core";
import type { StoreConfig } from "./admin-writes.js";
import { parseAlias, parseCaller, parseKey } from "./parse.js";
import { tables } from "./tables.js";

/**
 * What only the admin side needs. Lists are table scans, which is fine for a
 * small mockup and would not be for a large deployment.
 */
export interface AdminReads {
  listCallers(): Promise<Caller[]>;
  listAliases(): Promise<ModelAlias[]>;
  listKeys(id: CallerId): Promise<ApiKeyRecord[]>;
  /** Keeps the first revocation time. Fails for a key that does not exist. */
  revokeKey(hash: KeyHash, at: Date): Promise<void>;
}

type Filter = {
  readonly FilterExpression: string;
  readonly ExpressionAttributeNames: Record<string, string>;
  readonly ExpressionAttributeValues: Record<string, string>;
};

export function createAdminReads({ client, names }: StoreConfig): AdminReads {
  const scan = async <T>(
    tableName: string,
    parse: (item: unknown, key: string) => T,
    keyField: string,
    filter?: Filter,
  ): Promise<T[]> => {
    const rows: T[] = [];
    const pages = paginateScan(
      { client },
      { TableName: tableName, ConsistentRead: true, ...filter },
    );
    for await (const page of pages) {
      for (const item of page.Items ?? []) {
        rows.push(parse(item, String(item[keyField])));
      }
    }
    return rows;
  };

  return {
    listCallers: () => scan(names.callers, parseCaller, tables.callers.pk),
    listAliases: () => scan(names.models, parseAlias, tables.models.pk),
    listKeys: (id) =>
      scan(names.keys, parseKey, tables.keys.pk, {
        FilterExpression: "#callerId = :callerId",
        ExpressionAttributeNames: { "#callerId": "callerId" },
        ExpressionAttributeValues: { ":callerId": id },
      }),
    async revokeKey(hash, at) {
      await client.send(
        new UpdateCommand({
          TableName: names.keys,
          Key: { [tables.keys.pk]: hash },
          UpdateExpression: "SET #revokedAt = if_not_exists(#revokedAt, :at)",
          ConditionExpression: "attribute_exists(#hash)",
          ExpressionAttributeNames: {
            "#revokedAt": "revokedAt",
            "#hash": tables.keys.pk,
          },
          ExpressionAttributeValues: { ":at": at.toISOString() },
        }),
      );
    },
  };
}
