import { parseArgs } from "node:util";
import {
  CloudFormationClient,
  DescribeStacksCommand,
} from "@aws-sdk/client-cloudformation";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { Provider } from "@gateway/core";
import { createDocumentClient, createDynamoStore } from "@gateway/storage";
import {
  DEFAULT_REGION,
  GATEWAY_URL_OUTPUT,
  STACK_NAME,
  TABLE_OUTPUTS,
} from "../lib/config.js";
import { seedGateway } from "../lib/seed.js";

const { values } = parseArgs({
  options: {
    region: { type: "string", default: DEFAULT_REGION },
    provider: { type: "string", default: "anthropic" },
    model: { type: "string" },
  },
});

function parseProvider(value: string): Provider {
  if (value === "anthropic" || value === "openai") return value;
  throw new Error(`--provider must be anthropic or openai, not ${value}`);
}
const provider = parseProvider(values.provider);
const region = values.region;

const { Stacks } = await new CloudFormationClient({ region }).send(
  new DescribeStacksCommand({ StackName: STACK_NAME }),
);
const outputs = new Map(
  Stacks?.[0]?.Outputs?.map((o) => [o.OutputKey, o.OutputValue]),
);
function output(name: string): string {
  const value = outputs.get(name);
  if (!value) {
    throw new Error(`stack ${STACK_NAME} in ${region} has no output ${name}`);
  }
  return value;
}

const gatewayUrl = output(GATEWAY_URL_OUTPUT);
const store = createDynamoStore({
  client: createDocumentClient(new DynamoDBClient({ region })),
  names: {
    callers: output(TABLE_OUTPUTS.callers),
    keys: output(TABLE_OUTPUTS.keys),
    models: output(TABLE_OUTPUTS.models),
    usage: output(TABLE_OUTPUTS.usage),
  },
});

const { rawKey, alias } = await seedGateway(store, {
  provider,
  ...(values.model === undefined ? {} : { upstreamModel: values.model }),
  now: new Date(),
});

console.log(`gateway key (shown once): ${rawKey}`);
console.log(`model: ${alias} (${provider})`);
console.log(
  provider === "anthropic"
    ? `ANTHROPIC_BASE_URL=${gatewayUrl}/anthropic ANTHROPIC_API_KEY=<key>`
    : `OPENAI_BASE_URL=${gatewayUrl}/openai/v1 OPENAI_API_KEY=<key>`,
);
