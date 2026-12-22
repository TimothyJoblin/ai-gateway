import { serve } from "@hono/node-server";
import { createFakeProviderApp } from "./server.js";

const port = Number(process.env.PORT ?? 8788);
const chunkDelayMs = Number(process.env.FAKE_CHUNK_DELAY_MS ?? 0);
serve(
  { fetch: createFakeProviderApp({ chunkDelayMs }).fetch, port },
  (info) => {
    console.log(`fake provider listening on http://localhost:${info.port}`);
  },
);
