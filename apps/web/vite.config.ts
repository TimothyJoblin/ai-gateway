import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * The page reads /config.json at run time. A deploy writes that file into the
 * bucket, and this serves it from the environment for `vite dev`.
 */
function devConfig(): Plugin {
  return {
    name: "dev-config",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/config.json", (_request, response) => {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            region: process.env.AWS_REGION ?? "ap-southeast-2",
            userPoolId: process.env.USER_POOL_ID,
            userPoolClientId: process.env.USER_POOL_CLIENT_ID,
            adminApiUrl: process.env.ADMIN_API_URL,
          }),
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devConfig()],
  // The admin API allows this origin, so a busy port must not move it.
  server: { port: 5173, strictPort: true },
});
