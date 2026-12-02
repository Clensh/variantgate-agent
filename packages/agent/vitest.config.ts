import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      exclude: [
        "src/bin.ts",
        "src/node-io.ts",
        "src/node-mcp.ts",
        "src/test-*.ts",
        "src/**/*.test.ts",
      ],
      include: ["src/**/*.ts"],
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      thresholds: { branches: 90, functions: 100, lines: 100 },
    },
    include: ["src/**/*.test.ts"],
    testTimeout: 1000,
  },
});
