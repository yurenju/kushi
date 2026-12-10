import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// The commit the build shows, to tell which version is deployed. CI passes
// it in KUSHI_COMMIT_SHA: on a pull request that is the PR head, because
// the checked-out commit is GitHub's merge commit, which the PR page never
// shows. Local builds, and an unset or empty variable, fall back to git.
const shaFromEnv = process.env["KUSHI_COMMIT_SHA"] ?? "";
const commitSha =
  shaFromEnv !== ""
    ? shaFromEnv
    : execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

// Light `paper` from src/app/styles/tokens.css; the manifest takes one colour.
const PAPER = "#f6f5f2";

export default defineConfig({
  define: {
    "import.meta.env.VITE_COMMIT_SHORT": JSON.stringify(commitSha.slice(0, 7)),
  },
  plugins: [
    react(),
    VitePWA({
      // A new version takes over quietly on the next load; no update prompt.
      registerType: "autoUpdate",
      // Emit registerSW.js and load it from index.html; scripts/verify-dist.ts checks for it.
      injectRegister: "script",
      // No service worker in `pnpm dev`, so caching never gets in the way of development.
      devOptions: { enabled: false },
      manifest: {
        name: "Kushi",
        short_name: "Kushi",
        lang: "zh-Hant",
        start_url: "/",
        display: "standalone",
        background_color: PAPER,
        theme_color: PAPER,
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: { globPatterns: ["**/*.{js,css,html,svg,png}"] },
    }),
  ],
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
