import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { createDocumentClient, createDynamoStore } from "@gateway/storage";
import { handle } from "@hono/aws-lambda";
import { createAdminApp } from "./app.js";
import { TABLE_ENV } from "./contract.js";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`missing environment variable ${name}`);
  }
  return value;
}

const store = createDynamoStore({
  client: createDocumentClient(new DynamoDBClient({})),
  names: {
    callers: required(TABLE_ENV.callers),
    keys: required(TABLE_ENV.keys),
    models: required(TABLE_ENV.models),
    usage: required(TABLE_ENV.usage),
  },
});

export const handler = handle(createAdminApp({ store, now: () => new Date() }));
