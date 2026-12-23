import { Hono } from "hono";
import { requireAdmin } from "./auth.js";
import { callerRoutes } from "./callers.js";
import { connectionRoutes } from "./connections.js";
import { ApiError, errorBody } from "./errors.js";
import { meRoutes } from "./me.js";
import { modelRoutes } from "./models.js";
import type { AdminDeps } from "./store.js";
import { userRoutes } from "./users.js";

export type { AdminApiStore, AdminDeps, ConnectionKeys } from "./store.js";

const SELF_SERVICE = /^\/me(\/|$)/;

export function createAdminApp(deps: AdminDeps): Hono {
  const app = new Hono();
  // Everything needs the admin group except `/me`, so a new route is closed
  // unless it is put there on purpose.
  app.use((c, next) =>
    SELF_SERVICE.test(c.req.path) ? next() : requireAdmin(c, next),
  );
  app.route("/me", meRoutes(deps));
  app.route("/callers", callerRoutes(deps));
  app.route("/models", modelRoutes(deps));
  app.route("/connections", connectionRoutes(deps));
  app.route("/users", userRoutes(deps));
  app.notFound((c) => c.json(errorBody("not_found", "No such route"), 404));
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json(errorBody(error.code, error.message), error.status);
    }
    console.error(error);
    return c.json(errorBody("internal_error", "Internal error"), 500);
  });
  return app;
}
