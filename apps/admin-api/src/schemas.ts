import {
  type AliasChange,
  aliasId,
  callerId,
  periodKeyFromString,
} from "@gateway/core";
import { z } from "zod";

/** A string that one of core's branded constructors accepts. */
function branded<T>(make: (raw: string) => T) {
  return z.string().transform((raw, ctx) => {
    try {
      return make(raw);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      ctx.addIssue({ code: "custom", message: error.message });
      return z.NEVER;
    }
  });
}

const alias = branded(aliasId);
const name = z.string().trim().min(1).max(200);
const grants = z
  .array(alias)
  .transform((values) => [...new Set(values)])
  .readonly();
const limit = z
  .strictObject({
    tokens: z.int().positive(),
    period: z.enum(["day", "month"]),
  })
  .nullable();

const newCallerBase = {
  name,
  grants: grants.default([]),
  limit: limit.default(null),
};

export const newCaller = z.discriminatedUnion("kind", [
  z.strictObject({
    ...newCallerBase,
    kind: z.literal("person"),
    cognitoSub: z.string().min(1),
  }),
  z.strictObject({
    ...newCallerBase,
    kind: z.literal("app"),
    ownerId: branded(callerId),
  }),
]);

/** An app someone makes for themselves. The rest comes from its owner. */
export const newOwnApp = z.strictObject({
  name,
  grants: z
    .array(alias)
    .min(1, "choose at least one model")
    .transform((values) => [...new Set(values)])
    .readonly(),
});

export const callerPatch = z
  .strictObject({
    name: name.exactOptional(),
    status: z.enum(["active", "suspended"]).exactOptional(),
    grants: grants.exactOptional(),
    limit: limit.exactOptional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, "nothing to change");

const upstreamModel = z.string().min(1).max(200);

export const newAlias = z.strictObject({
  id: alias,
  provider: z.enum(["anthropic", "openai"]),
  upstreamModel,
});

export const aliasPatch = z.union(
  [
    z
      .strictObject({ upstreamModel })
      .transform((body): AliasChange => ({ type: "repoint", ...body })),
    z
      .strictObject({ status: z.literal("deprecated") })
      .transform((): AliasChange => ({ type: "deprecate" })),
    z
      .strictObject({ status: z.literal("retired"), replacedBy: alias })
      .transform(
        ({ replacedBy }): AliasChange => ({ type: "retire", replacedBy }),
      ),
  ],
  {
    error:
      'send one of {upstreamModel}, {status: "deprecated"} or {status: "retired", replacedBy}',
  },
);

export const grantMove = z.strictObject({ to: alias });

export const usageQuery = z.object({
  period: branded(periodKeyFromString).exactOptional(),
});
