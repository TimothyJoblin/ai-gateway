import {
  aliasId,
  callerId,
  generateApiKey,
  type Provider,
} from "@gateway/core";
import type { AdminWrites } from "@gateway/storage";

export const SEED_MODELS = {
  anthropic: { alias: "claude-standard", upstream: "claude-sonnet-5-5" },
  openai: { alias: "gpt-standard", upstream: "gpt-5.2" },
} as const satisfies Record<Provider, { alias: string; upstream: string }>;

/** A cap on what a leaked first key can spend. */
export const SEED_LIMIT = { tokens: 100_000, period: "day" } as const;

export type SeedOptions = {
  readonly provider: Provider;
  readonly upstreamModel?: string;
  readonly now: Date;
};

export type Seeded = { readonly rawKey: string; readonly alias: string };

/**
 * Writes one alias, one person granted it, and one new key. The alias and the
 * person have fixed ids, so a rerun overwrites them. Earlier keys keep working.
 */
export async function seedGateway(
  writes: AdminWrites,
  { provider, upstreamModel, now }: SeedOptions,
): Promise<Seeded> {
  const model = SEED_MODELS[provider];
  const alias = aliasId(model.alias);
  const person = callerId("seed-person");
  const key = generateApiKey();

  await writes.putAlias({
    id: alias,
    provider,
    upstreamModel: upstreamModel ?? model.upstream,
    status: "active",
  });
  await writes.putCaller({
    kind: "person",
    id: person,
    name: "Seed person",
    cognitoSub: "seed-person",
    grants: [alias],
    limit: SEED_LIMIT,
    status: "active",
  });
  await writes.putKey({
    hash: key.hash,
    callerId: person,
    prefix: key.prefix,
    createdAt: now.toISOString(),
  });
  return { rawKey: key.raw, alias };
}
