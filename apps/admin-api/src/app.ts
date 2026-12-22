import { Hono } from "hono";
import { requireAdmin } from "./auth.js";
import { callerRoutes } from "./callers.js";
import { ApiError, errorBody } from "./errors.js";
import { modelRoutes } from "./models.js";
import type { AdminDeps } from "./store.js";

export type { AdminApiStore, AdminDeps } from "./store.js";

export function createAdminApp(deps: AdminDeps): Hono {
  const app = new Hono();
  app.use(requireAdmin);
  app.route("/callers", callerRoutes(deps));
  app.route("/models", modelRoutes(deps));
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
