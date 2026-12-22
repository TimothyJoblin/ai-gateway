import { serve } from "@hono/node-server";
import { createFakeProviderApp } from "./server.js";

const port = Number(process.env.PORT ?? 8788);
serve({ fetch: createFakeProviderApp().fetch, port }, (info) => {
  console.log(`fake provider listening on http://localhost:${info.port}`);
});
