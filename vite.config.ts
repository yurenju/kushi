import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    projects: [
      {
        // lib/, core/, editor/core/, and tooling: no DOM, plain Node.
        test: {
          name: "node",
          environment: "node",
          include: [
            "src/lib/**/*.test.ts",
            "src/core/**/*.test.ts",
            "src/editor/core/**/*.test.ts",
            "scripts/**/*.test.ts",
            "lint/**/*.test.ts",
          ],
        },
      },
      {
        // editor/view/, adapters/, app/: a real Chromium, never jsdom (see docs/agents/testing.md).
        extends: true,
        test: {
          name: "browser",
          include: [
            "src/editor/view/**/*.test.{ts,tsx}",
            "src/adapters/**/*.test.{ts,tsx}",
            "src/app/**/*.test.{ts,tsx}",
          ],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
