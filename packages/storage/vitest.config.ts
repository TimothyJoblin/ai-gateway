import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "storage",
    include: ["{src,testing,scripts}/**/*.test.ts"],
    globalSetup: ["./testing/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
