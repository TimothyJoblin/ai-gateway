import type { CreateTableCommandInput } from "@aws-sdk/client-dynamodb";

export const tables = {
  callers: { pk: "id" },
  connections: { pk: "id" },
  keys: { pk: "hash" },
  models: { pk: "id" },
  usage: { pk: "callerId", sk: "periodKey" },
} as const;

export const keyAttributeType = "S" as const;

export type TableId = keyof typeof tables;
export type TableNames = Readonly<Record<TableId, string>>;

/** Environment variables that hand a Lambda function its table names. */
export const TABLE_ENV: Readonly<Record<TableId, string>> = {
  callers: "CALLERS_TABLE",
  connections: "CONNECTIONS_TABLE",
  keys: "KEYS_TABLE",
  models: "MODELS_TABLE",
  usage: "USAGE_TABLE",
};

type TableDef = { readonly pk: string; readonly sk?: string };

function createTableInput(
  tableName: string,
  def: TableDef,
): CreateTableCommandInput {
  const keys = [
    { name: def.pk, keyType: "HASH" as const },
    ...(def.sk ? [{ name: def.sk, keyType: "RANGE" as const }] : []),
  ];
  return {
    TableName: tableName,
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: keys.map(({ name }) => ({
      AttributeName: name,
      AttributeType: keyAttributeType,
    })),
    KeySchema: keys.map(({ name, keyType }) => ({
      AttributeName: name,
      KeyType: keyType,
    })),
  };
}

export function createTableInputs(
  names: TableNames,
): CreateTableCommandInput[] {
  const ids = Object.keys(tables) as TableId[];
  return ids.map((id) => createTableInput(names[id], tables[id]));
}
