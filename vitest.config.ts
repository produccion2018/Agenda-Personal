import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Pruebas unitarias e de integración (las E2E usan Playwright: playwright.config.ts)
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
