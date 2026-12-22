import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import { ADMIN_GROUP } from "./contract.js";
import { ApiError } from "./errors.js";

// An HTTP API passes a list claim on as one string, "[admins staff]". Group
// names cannot hold whitespace, so splitting on it is exact.
const groups = z.union([
  z.array(z.string()),
  z.string().transform((value) => value.replace(/^\[|\]$/g, "").split(/\s+/)),
]);

/** The part of the Lambda event that the JWT authorizer fills in. */
function authorizerClaims<T extends z.ZodType>(claims: T) {
  return z.object({
    event: z.object({
      requestContext: z.object({
        authorizer: z.object({ jwt: z.object({ claims }) }),
      }),
    }),
  });
}

const adminBindings = authorizerClaims(z.object({ "cognito:groups": groups }));
const userBindings = authorizerClaims(z.object({ sub: z.string().min(1) }));

/**
 * API Gateway proves the token is genuine before the function runs. It cannot
 * check groups, so this does. Anything it cannot read is refused.
 */
export const requireAdmin: MiddlewareHandler = async (c, next) => {
  const bindings = adminBindings.safeParse(c.env);
  const member =
    bindings.success &&
    bindings.data.event.requestContext.authorizer.jwt.claims[
      "cognito:groups"
    ].includes(ADMIN_GROUP);
  if (!member) {
    throw new ApiError(
      403,
      "forbidden",
      `Only members of the ${ADMIN_GROUP} group may do this`,
    );
  }
  await next();
};

/** The Cognito user id of whoever signed in. */
export function signedInSub(c: Context): string {
  const bindings = userBindings.safeParse(c.env);
  if (!bindings.success) {
    throw new ApiError(403, "forbidden", "The token names no user");
  }
  return bindings.data.event.requestContext.authorizer.jwt.claims.sub;
}
