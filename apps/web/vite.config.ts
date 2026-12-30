import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { cspHeaders } from "../../scripts/app-csp.ts";
import { colorToken, readTokensCss } from "../../scripts/color-tokens.ts";
import { translations } from "./translations-plugin.ts";
import { serverRoutePatterns, serverRoutes } from "../../scripts/server-routes.ts";

// The commit the build shows, to tell which version is deployed. CI passes
// it in KUSHI_COMMIT_SHA: on a pull request that is the PR head, because
// the checked-out commit is GitHub's merge commit, which the PR page never
// shows. Local builds, and an unset or empty variable, fall back to git.
const shaFromEnv = process.env["KUSHI_COMMIT_SHA"] ?? "";
const commitSha =
  shaFromEnv !== ""
    ? shaFromEnv
    : execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

// The manifest and theme-color cannot use CSS variables, so they take the
// colours from tokens.css at build time. The manifest takes one colour, for the
// splash screen: light.
const tokens = readTokensCss();
const lightPaper = colorToken(tokens, "light", "paper");
const darkPaper = colorToken(tokens, "dark", "paper");

const { plugins: translationPlugins, worker: translationsWorker } = translations();

/**
 * The manifest has no theme_color, on purpose. Chrome on Android paints the
 * navigation bar under the installed app with it, in dark mode too; without it
 * the bar follows the system's theme. The status bar takes the page's own
 * theme-color, below.
 *
 * Undefined rather than left out, because VitePWA fills a missing one with a
 * green of its own. Typed as `object` because its types do not allow undefined.
 * Its warning that the app cannot be installed without one is wrong.
 */
const noThemeColor: object = { theme_color: undefined };

/** Browser chrome colour per colour scheme, matching the page background. */
const themeColor = (): Plugin => ({
  name: "kushi:theme-color",
  transformIndexHtml: () =>
    (
      [
        ["light", lightPaper],
        ["dark", darkPaper],
      ] as const
    ).map(([scheme, color]) => ({
      tag: "meta",
      attrs: { name: "theme-color", content: color, media: `(prefers-color-scheme: ${scheme})` },
      injectTo: "head",
    })),
});

/**
 * Emits version.json with the full commit. The app fetches it past every
 * cache to tell whether a newer version is deployed, even when its service
 * worker has not noticed yet.
 */
const versionJson = (): Plugin => ({
  name: "kushi:version-json",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "version.json",
      source: `${JSON.stringify({ commit: commitSha })}\n`,
    });
  },
});

/**
 * Emits `_headers` with the app's Content-Security-Policy, made from the
 * built index.html: it allows the inline scripts there by their hashes. Not
 * in `pnpm dev`, whose hot reloading adds inline scripts of its own.
 */
const contentSecurityPolicy = (): Plugin => ({
  name: "kushi:content-security-policy",
  apply: "build",
  generateBundle: {
    // After Vite has put index.html in the bundle.
    order: "post",
    handler(_options, bundle) {
      const html = bundle["index.html"];
      if (html?.type !== "asset") this.error("The build has no index.html to make the CSP from.");
      const source =
        typeof html.source === "string" ? html.source : new TextDecoder().decode(html.source);
      this.emitFile({ type: "asset", fileName: "_headers", source: cspHeaders(source) });
    },
  },
});

export default defineConfig({
  // `pnpm diagnostics` reads the deployed maps to turn a stack back into places in
  // the source, which is public anyway. The service worker does not precache them:
  // no .map in its globPatterns below.
  build: {
    sourcemap: true,
    // All the CSS in one file, in the order `pnpm dev` and the tests load it.
    // Split by route, what two routes share comes before the entry's own, so
    // base.css wins over a component's rule of the same specificity.
    // scripts/verify-dist.ts checks that there is one.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: "styles", test: /\.css$/ }] } },
    },
  },
  define: {
    "import.meta.env.VITE_COMMIT_SHORT": JSON.stringify(commitSha.slice(0, 7)),
    // For the Diagnostic Log. CI says when it builds a PR preview; every other build is production.
    "import.meta.env.VITE_COMMIT": JSON.stringify(commitSha),
    "import.meta.env.VITE_ENVIRONMENT": JSON.stringify(
      process.env["KUSHI_ENVIRONMENT"] === "preview" ? "preview" : "production",
    ),
  },
  plugins: [
    // Reads tsr.config.json; must come before react() so route files are split first.
    tanstackRouter(),
    react(),
    translationPlugins,
    themeColor(),
    versionJson(),
    contentSecurityPolicy(),
    VitePWA({
      // The app decides when a waiting version takes over: right away when it
      // is found on load, after the viewer taps 更新 when found in use. See
      // src/app/update/ and issue #34.
      registerType: "prompt",
      // src/app/update/ registers through virtual:pwa-register.
      injectRegister: false,
      // No service worker in `pnpm dev`, so caching never gets in the way of development.
      devOptions: { enabled: false },
      manifest: {
        name: "Kushi",
        short_name: "Kushi",
        lang: "en",
        start_url: "/",
        display: "standalone",
        background_color: lightPaper,
        ...noThemeColor,
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png}"],
        // Each device keeps the translations of the languages it uses, and no
        // others: this script sees to it as a new version installs.
        importScripts: [translationsWorker],
        globIgnores: ["translations/**"],
        // Navigations to the server's own pages (sign-in, consent, setup,
        // account) go to the Worker, not to the cached app shell.
        navigateFallbackDenylist: serverRoutePatterns(
          serverRoutes(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")),
        ),
        // Fonts come in hundreds of unicode-range slices, tens of MB in all,
        // so they are not precached. Each slice a page uses is kept once
        // fetched (file names carry a hash), so text seen before reads offline.
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === "font",
            handler: "CacheFirst",
            options: { cacheName: "fonts" },
          },
        ],
      },
    }),
  ],
});
