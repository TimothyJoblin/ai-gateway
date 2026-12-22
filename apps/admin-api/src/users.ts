import { Hono } from "hono";
import type { UsersResponse } from "./responses.js";
import type { AdminDeps } from "./store.js";

/** The sign-in users, so an admin can pick one instead of pasting a sub. */
export function userRoutes({ store, listUsers }: AdminDeps): Hono {
  const routes = new Hono();

  routes.get("/", async (c) => {
    const [users, callers] = await Promise.all([
      listUsers(),
      store.listCallers(),
    ]);
    const linked = new Map(
      callers.flatMap((caller) =>
        caller.kind === "person" ? [[caller.cognitoSub, caller.id]] : [],
      ),
    );
    return c.json({
      users: users
        .sort((a, b) => a.username.localeCompare(b.username))
        .map((user) => {
          const callerId = linked.get(user.sub);
          return callerId === undefined ? user : { ...user, callerId };
        }),
    } satisfies UsersResponse);
  });

  return routes;
}
