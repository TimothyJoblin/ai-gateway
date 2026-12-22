import { randomUUID } from "node:crypto";
import type { TableNames } from "../src/tables.js";

export function freshTableNames(): TableNames {
  const suffix = randomUUID();
  return {
    callers: `callers-${suffix}`,
    keys: `keys-${suffix}`,
    models: `models-${suffix}`,
    usage: `usage-${suffix}`,
  };
}
