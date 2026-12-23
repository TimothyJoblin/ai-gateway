import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createDocumentClient, createDynamoStore } from "@gateway/storage";
import { createGatewayApp } from "./app.js";
import {
  ANTHROPIC_KEY_PARAM_ENV,
  OPENAI_KEY_PARAM_ENV,
  ORIGIN_SECRET_ARN_ENV,
  TABLE_ENV,
} from "./contract.js";
import { createStreamingHandler } from "./lambda-stream.js";
import { jsonLogger } from "./log.js";
import type { UpstreamConfig } from "./providers.js";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`missing environment variable ${name}`);
  }
  return value;
}

async function readOriginSecret(secretArn: string): Promise<string> {
  const { SecretString } = await new SecretsManagerClient({}).send(
    new GetSecretValueCommand({ SecretId: secretArn }),
  );
  if (!SecretString) throw new Error("the origin secret is empty");
  return SecretString;
}

/** A provider with no key parameter configured is off. */
async function readUpstream(
  paramEnv: string,
  baseUrl: string,
): Promise<UpstreamConfig | undefined> {
  const name = process.env[paramEnv];
  if (!name) return undefined;
  const { Parameter } = await new SSMClient({}).send(
    new GetParameterCommand({ Name: name, WithDecryption: true }),
  );
  if (!Parameter?.Value) throw new Error(`parameter ${name} is empty`);
  return { baseUrl, apiKey: Parameter.Value };
}

// Read once per cold start. A failure here fails the init, so Lambda retries it
// on the next call instead of caching a broken configuration.
const [originSecret, anthropic, openai] = await Promise.all([
  readOriginSecret(required(ORIGIN_SECRET_ARN_ENV)),
  readUpstream(ANTHROPIC_KEY_PARAM_ENV, "https://api.anthropic.com"),
  readUpstream(OPENAI_KEY_PARAM_ENV, "https://api.openai.com"),
]);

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

export const handler = createStreamingHandler((waitUntil) =>
  createGatewayApp({
    store,
    providers: {
      ...(anthropic ? { anthropic } : {}),
      ...(openai ? { openai } : {}),
    },
    originSecret,
    now: () => new Date(),
    log: jsonLogger(),
    waitUntil,
  }),
);
