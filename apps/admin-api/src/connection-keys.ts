import {
  DeleteParameterCommand,
  ParameterNotFound,
  PutParameterCommand,
  type SSMClient,
} from "@aws-sdk/client-ssm";
import { connectionKeyName } from "@gateway/storage";
import type { ConnectionKeys } from "./store.js";

export function ssmConnectionKeys(
  client: SSMClient,
  prefix: string,
): ConnectionKeys {
  return {
    async put(id, key) {
      await client.send(
        new PutParameterCommand({
          Name: connectionKeyName(prefix, id),
          Value: key,
          Type: "SecureString",
          Overwrite: true,
        }),
      );
    },
    async delete(id) {
      try {
        await client.send(
          new DeleteParameterCommand({ Name: connectionKeyName(prefix, id) }),
        );
      } catch (error) {
        if (!(error instanceof ParameterNotFound)) throw error;
      }
    },
  };
}
