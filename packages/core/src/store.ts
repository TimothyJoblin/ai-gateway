import type { CallerId, KeyHash, PeriodKey } from "./ids.js";
import type { ApiKeyRecord, Caller, ModelAlias, Usage } from "./types.js";

export interface GatewayStore {
  getKey(hash: KeyHash): Promise<ApiKeyRecord | undefined>;
  getCaller(id: CallerId): Promise<Caller | undefined>;
  getAlias(id: string): Promise<ModelAlias | undefined>;
  getUsage(id: CallerId, period: PeriodKey): Promise<Usage>;
  addUsage(id: CallerId, period: PeriodKey, usage: Usage): Promise<void>;
}
