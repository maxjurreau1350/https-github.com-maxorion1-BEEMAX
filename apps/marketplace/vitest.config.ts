import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/chess/__tests__/**/*.test.ts"],
  },
});
