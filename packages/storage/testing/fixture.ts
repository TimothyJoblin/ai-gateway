import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { afterAll, beforeAll, inject } from "vitest";
import { createDocumentClient } from "../src/client.js";
import { createDynamoStore, type DynamoStore } from "../src/dynamo-store.js";
import type { TableNames } from "../src/tables.js";
import { createTables, rawClient } from "./dynamodb-local.js";
import { freshTableNames } from "./fixture-names.js";

export type Fixture = {
  store: DynamoStore;
  raw: DynamoDBDocumentClient;
  names: TableNames;
};

export const endpoint = inject("dynamoEndpoint");

export function useFreshTables(): Fixture {
  const fixture = {} as Fixture;
  let dropTables: () => Promise<void>;
  beforeAll(async () => {
    if (endpoint === null) return;
    const names = freshTableNames();
    dropTables = await createTables(endpoint, names);
    const client = createDocumentClient(rawClient(endpoint));
    fixture.names = names;
    fixture.raw = client;
    fixture.store = createDynamoStore({ client, names });
  });
  afterAll(async () => {
    await dropTables?.();
  });
  return fixture;
}
