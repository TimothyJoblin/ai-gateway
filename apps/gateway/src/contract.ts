// What the infrastructure must set up for the Lambda entry to run. `infra`
// imports these names, so the two sides cannot drift.
import type { TableId } from "@gateway/storage";

export { ORIGIN_SECRET_HEADER } from "./origin.js";

export const TABLE_ENV: Readonly<Record<TableId, string>> = {
  callers: "CALLERS_TABLE",
  keys: "KEYS_TABLE",
  models: "MODELS_TABLE",
  usage: "USAGE_TABLE",
};

export const ORIGIN_SECRET_ARN_ENV = "ORIGIN_SECRET_ARN";
export const ANTHROPIC_KEY_PARAM_ENV = "ANTHROPIC_KEY_PARAM";
export const OPENAI_KEY_PARAM_ENV = "OPENAI_KEY_PARAM";
