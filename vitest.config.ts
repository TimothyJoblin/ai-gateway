import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "{packages,apps,infra,tools}/**/*.test.ts",
      "apps/*/e2e/**/*.e2e.ts",
    ],
    exclude: ["**/node_modules/**", "**/dist/**", "**/cdk.out/**"],
    passWithNoTests: true,
  },
});
