import type { TableId } from "@gateway/storage";

export const STACK_NAME = "AiGateway";
export const DEFAULT_REGION = "ap-southeast-2";

/** Stack output ids that the seed script reads back. */
export const GATEWAY_URL_OUTPUT = "GatewayUrl";
export const TABLE_OUTPUTS: Readonly<Record<TableId, string>> = {
  callers: "CallersTableName",
  keys: "KeysTableName",
  models: "ModelsTableName",
  usage: "UsageTableName",
};
