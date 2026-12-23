import { Hono } from "hono";
import { errorResponse } from "./errors.js";
import { requireOriginSecret } from "./origin.js";
import { providerSpecs, providers } from "./providers.js";
import { type GatewayDeps, proxyHandler } from "./proxy.js";

export { createConnectionUpstream } from "./connection-upstream.js";
export { ORIGIN_SECRET_HEADER } from "./origin.js";
export type { GatewayDeps } from "./proxy.js";

export function createGatewayApp(deps: GatewayDeps): Hono {
  const app = new Hono();
  if (deps.originSecret !== undefined) {
    app.use(requireOriginSecret(deps.originSecret));
  }
  app.get("/health", (c) => c.json({ ok: true }));

  for (const provider of providers) {
    const sub = new Hono();
    sub.post(providerSpecs[provider].path, proxyHandler(deps, provider));
    sub.onError(() =>
      errorResponse(provider, {
        status: 502,
        type: "api_error",
        code: "internal_error",
        message: "Internal gateway error",
      }),
    );
    app.route(`/${provider}`, sub);
  }
  return app;
}
