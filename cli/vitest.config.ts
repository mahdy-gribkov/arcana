import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "lcov"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "src/testing/**",
        "src/types.ts",
        "src/index.ts",
        // Interactive prompt flows (clack select/confirm loops), driven only by a person at a terminal.
        "src/interactive/browse.ts",
        "src/interactive/manage.ts",
        "src/interactive/menu.ts",
        "src/interactive/optimize-flow.ts",
        "src/interactive/search.ts",
        "src/interactive/setup.ts",
        "src/interactive/skill-detail.ts",
        "src/compress/index.ts",
        "src/providers/base.ts",
        "src/providers/arcana.ts",
        "src/constants.ts",
        "node_modules",
        "dist",
      ],
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 95,
        lines: 90,
      },
    },
    testTimeout: 15000,
  },
});
