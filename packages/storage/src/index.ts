export type { AdminReads } from "./admin-reads.js";
export type { AdminWrites } from "./admin-writes.js";
export { createDocumentClient } from "./client.js";
export type { DynamoStore, DynamoStoreConfig } from "./dynamo-store.js";
export { createDynamoStore } from "./dynamo-store.js";
export {
  parseAlias,
  parseCaller,
  parseKey,
  parseUsage,
  RowParseError,
} from "./parse.js";
export type { TableId, TableNames } from "./tables.js";
export {
  createTableInputs,
  keyAttributeType,
  TABLE_ENV,
  tables,
} from "./tables.js";
