import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";

export const ORIGIN_SECRET_HEADER = "x-origin-secret";

const digest = (value: string): Buffer =>
  createHash("sha256").update(value).digest();

export function requireOriginSecret(secret: string): MiddlewareHandler {
  const expected = digest(secret);
  return async (c, next) => {
    const sent = c.req.header(ORIGIN_SECRET_HEADER);
    if (sent === undefined || !timingSafeEqual(digest(sent), expected)) {
      return c.json({ error: "forbidden" }, 403);
    }
    await next();
  };
}
