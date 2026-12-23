import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SSMClient } from "@aws-sdk/client-ssm";
import { createDocumentClient, createDynamoStore } from "@gateway/storage";
import { handle } from "@hono/aws-lambda";
import { createAdminApp } from "./app.js";
import { listPoolUsers } from "./cognito.js";
import { ssmConnectionKeys } from "./connection-keys.js";
import {
  CONNECTION_KEY_PREFIX_ENV,
  TABLE_ENV,
  USER_POOL_ENV,
} from "./contract.js";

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
    connections: required(TABLE_ENV.connections),
    keys: required(TABLE_ENV.keys),
    models: required(TABLE_ENV.models),
    usage: required(TABLE_ENV.usage),
  },
});

const listUsers = listPoolUsers(
  new CognitoIdentityProviderClient({}),
  required(USER_POOL_ENV),
);

const connectionKeys = ssmConnectionKeys(
  new SSMClient({}),
  required(CONNECTION_KEY_PREFIX_ENV),
);

export const handler = handle(
  createAdminApp({ store, connectionKeys, listUsers, now: () => new Date() }),
);
