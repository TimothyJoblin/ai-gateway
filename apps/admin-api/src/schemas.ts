import {
  type AliasChange,
  type AliasId,
  aliasId,
  type ConnectionId,
  callerId,
  connectionId,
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

export const callerPatch = z
  .strictObject({
    name: name.exactOptional(),
    status: z.enum(["active", "suspended"]).exactOptional(),
    grants: grants.exactOptional(),
    limit: limit.exactOptional(),
    ownerId: branded(callerId).exactOptional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, "nothing to change");

const upstreamModel = z.string().min(1).max(200);
const provider = z.enum(["anthropic", "openai"]);
const connection = branded(connectionId);

export const newAlias = z.union(
  [
    z.strictObject({ id: alias, upstreamModel, connectionId: connection }),
    z.strictObject({ id: alias, upstreamModel, provider }),
  ],
  {
    error:
      "send {id, upstreamModel, connectionId} or {id, upstreamModel, provider}",
  },
);

/** A patch names a connection by id. The handler looks it up. */
export type AliasPatch =
  | {
      readonly type: "repoint";
      readonly upstreamModel: string;
      readonly connectionId?: ConnectionId | null;
    }
  | Exclude<AliasChange, { type: "repoint" }>;

export const aliasPatch = z.union(
  [
    z
      .strictObject({
        upstreamModel,
        connectionId: connection.nullable().exactOptional(),
      })
      .transform((body): AliasPatch => ({ type: "repoint", ...body })),
    z
      .strictObject({ status: z.literal("deprecated") })
      .transform((): AliasPatch => ({ type: "deprecate" })),
    z
      .strictObject({ status: z.literal("retired"), replacedBy: alias })
      .transform(
        ({ replacedBy }: { replacedBy: AliasId }): AliasPatch => ({
          type: "retire",
          replacedBy,
        }),
      ),
  ],
  {
    error:
      'send one of {upstreamModel, connectionId?}, {status: "deprecated"} or {status: "retired", replacedBy}',
  },
);

/** Stored keys are sent as a header, so only visible ASCII can work. */
const apiKey = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .regex(/^[\x21-\x7e]+$/, "must be printable ASCII with no spaces");

const baseUrl = z
  .string()
  .trim()
  .max(2048)
  .transform((raw, ctx) => {
    const url = URL.parse(raw);
    if (
      url?.protocol !== "https:" ||
      url.username !== "" ||
      url.password !== "" ||
      /[?#]/.test(raw)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "must be an https URL with no user, query or fragment",
      });
      return z.NEVER;
    }
    return url.href.replace(/\/+$/, "");
  });

export const newConnection = z.strictObject({
  name,
  provider,
  baseUrl: baseUrl.exactOptional(),
  apiKey,
});

/** The provider and base URL never change, so a stored key keeps its host. */
export const connectionPatch = z.strictObject({ apiKey });

export const grantMove = z.strictObject({ to: alias });

export const usageQuery = z.object({
  period: branded(periodKeyFromString).exactOptional(),
});
