import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    testTimeout: 10000,
    exclude: ["dist/**", "node_modules/**"],
    coverage: {
      provider: "v8",
      exclude: ["dist/**", "src/e2e/**"],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
