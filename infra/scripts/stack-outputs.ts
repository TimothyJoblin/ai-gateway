import {
  CloudFormationClient,
  DescribeStacksCommand,
} from "@aws-sdk/client-cloudformation";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  createDocumentClient,
  createDynamoStore,
  type DynamoStore,
} from "@gateway/storage";
import { STACK_NAME, TABLE_OUTPUTS } from "../lib/config.js";

/** Reads the deployed stack's outputs, for the scripts that write to it. */
export async function readStack(region: string): Promise<{
  output: (name: string) => string;
  store: DynamoStore;
}> {
  const { Stacks } = await new CloudFormationClient({ region }).send(
    new DescribeStacksCommand({ StackName: STACK_NAME }),
  );
  const outputs = new Map(
    Stacks?.[0]?.Outputs?.map((o) => [o.OutputKey, o.OutputValue]),
  );
  const output = (name: string): string => {
    const value = outputs.get(name);
    if (!value) {
      throw new Error(`stack ${STACK_NAME} in ${region} has no output ${name}`);
    }
    return value;
  };
  const store = createDynamoStore({
    client: createDocumentClient(new DynamoDBClient({ region })),
    names: {
      callers: output(TABLE_OUTPUTS.callers),
      connections: output(TABLE_OUTPUTS.connections),
      keys: output(TABLE_OUTPUTS.keys),
      models: output(TABLE_OUTPUTS.models),
      usage: output(TABLE_OUTPUTS.usage),
    },
  });
  return { output, store };
}
