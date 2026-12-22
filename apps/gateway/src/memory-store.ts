import {
  type ApiKeyRecord,
  aliasId,
  type Caller,
  type CallerId,
  callerId,
  type GatewayStore,
  type KeyHash,
  type ModelAlias,
  type PeriodKey,
  type Usage,
} from "@gateway/core";
import { z } from "zod";

export type Seed = {
  readonly callers: readonly Caller[];
  readonly aliases: readonly ModelAlias[];
  readonly keys: readonly ApiKeyRecord[];
};

const id = z.string();

const limit = z
  .object({
    tokens: z.number().int().positive(),
    period: z.enum(["day", "month"]),
  })
  .nullable();

const callerBase = {
  id: id.transform(callerId),
  name: z.string(),
  grants: z.array(id.transform(aliasId)),
  limit,
  status: z.enum(["active", "suspended"]),
};

const callerSchema = z.discriminatedUnion("kind", [
  z.object({
    ...callerBase,
    kind: z.literal("person"),
    cognitoSub: z.string(),
  }),
  z.object({
    ...callerBase,
    kind: z.literal("app"),
    ownerId: id.transform(callerId),
  }),
]);

const aliasBase = { id: id.transform(aliasId), upstreamModel: z.string() };

const aliasSchema = z.discriminatedUnion("status", [
  z.object({
    ...aliasBase,
    provider: z.enum(["anthropic", "openai"]),
    status: z.enum(["active", "deprecated"]),
  }),
  z.object({
    ...aliasBase,
    provider: z.enum(["anthropic", "openai"]),
    status: z.literal("retired"),
    replacedBy: id.transform(aliasId).exactOptional(),
  }),
]);

export const seedSchema = z.object({
  callers: z.array(callerSchema),
  aliases: z.array(aliasSchema),
});

export function createMemoryStore(seed: Seed): GatewayStore {
  const keys = new Map<string, ApiKeyRecord>(seed.keys.map((k) => [k.hash, k]));
  const callers = new Map<string, Caller>(seed.callers.map((c) => [c.id, c]));
  const aliases = new Map<string, ModelAlias>(
    seed.aliases.map((a) => [a.id, a]),
  );
  const usage = new Map<string, Usage>();
  const usageKey = (caller: CallerId, period: PeriodKey) =>
    `${caller}|${period}`;

  return {
    getKey: async (hash: KeyHash) => keys.get(hash),
    getCaller: async (callerKey) => callers.get(callerKey),
    getAlias: async (aliasKey) => aliases.get(aliasKey),
    getUsage: async (caller, period) =>
      usage.get(usageKey(caller, period)) ?? { input: 0, output: 0 },
    addUsage: async (caller, period, added) => {
      const key = usageKey(caller, period);
      const current = usage.get(key) ?? { input: 0, output: 0 };
      usage.set(key, {
        input: current.input + added.input,
        output: current.output + added.output,
      });
    },
  };
}
