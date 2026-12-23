import type { Context } from "hono";
import { z } from "zod";
import { invalidRequest } from "./errors.js";

export function parse<T extends z.ZodType>(
  schema: T,
  value: unknown,
): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw invalidRequest(z.prettifyError(result.error));
  return result.data;
}

async function jsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw invalidRequest("The body must be JSON");
  }
}

export async function parseBody<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.output<T>> {
  return parse(schema, await jsonBody(c));
}

/**
 * For a body that carries a secret. The refusal repeats nothing that was sent,
 * not even the name of an unexpected field.
 */
export async function parseSecretBody<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.output<T>> {
  const result = schema.safeParse(await jsonBody(c));
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) =>
    issue.code === "unrecognized_keys"
      ? "unrecognized field"
      : `${issue.path.join(".") || "body"}: ${issue.message}`,
  );
  throw invalidRequest(problems.join("; "));
}
