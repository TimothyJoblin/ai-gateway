import type { TableId } from "@gateway/storage";

export const STACK_NAME = "AiGateway";
/** `AWS_REGION` picks the region for the deploy and every script. */
export const DEFAULT_REGION = process.env.AWS_REGION || "ap-southeast-2";

/** Stack output ids that the seed script reads back. */
export const GATEWAY_URL_OUTPUT = "GatewayUrl";
export const ADMIN_URL_OUTPUT = "AdminApiUrl";
export const WEB_URL_OUTPUT = "WebUrl";
export const USER_POOL_OUTPUT = "UserPoolId";
export const USER_POOL_CLIENT_OUTPUT = "UserPoolClientId";
export const TABLE_OUTPUTS: Readonly<Record<TableId, string>> = {
  callers: "CallersTableName",
  connections: "ConnectionsTableName",
  keys: "KeysTableName",
  models: "ModelsTableName",
  usage: "UsageTableName",
};
