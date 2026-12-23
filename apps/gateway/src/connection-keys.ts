import {
  GetParameterCommand,
  ParameterNotFound,
  type SSMClient,
} from "@aws-sdk/client-ssm";
import type { ConnectionId } from "@gateway/core";
import { connectionKeyName } from "@gateway/storage";

export function ssmKeyReader(client: SSMClient, prefix: string) {
  return async (id: ConnectionId): Promise<string | undefined> => {
    try {
      const { Parameter } = await client.send(
        new GetParameterCommand({
          Name: connectionKeyName(prefix, id),
          WithDecryption: true,
        }),
      );
      return Parameter?.Value;
    } catch (error) {
      if (error instanceof ParameterNotFound) return undefined;
      throw error;
    }
  };
}
