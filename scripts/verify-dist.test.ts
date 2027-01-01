import { describe, expect, test } from "vitest";
import { cspHeaders } from "./app-csp.ts";
import { findProblems } from "./verify-dist.ts";

const manifest = {
  name: "Kushi",
  start_url: "/",
  display: "standalone",
  icons: [
    { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
    { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
  ],
};

const INDEX_HTML =
  '<script>applyTheme()</script><script type="module" crossorigin src="/assets/index-abc.js"></script><link rel="manifest" href="/manifest.webmanifest">';

const installableDist = (): Map<string, string> =>
  new Map([
    ["index.html", INDEX_HTML],
    ["_headers", cspHeaders(INDEX_HTML)],
    ["assets/index-abc.js", "start()"],
    ["assets/index-abc.js.map", '{"version":3}'],
    ["manifest.webmanifest", JSON.stringify(manifest)],
    ["version.json", JSON.stringify({ commit: "4b23d6c0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6" })],
    ["sw.js", "precacheAndRoute([])"],
    ["pwa-192.png", ""],
    ["pwa-512.png", ""],
  ]);

describe("findProblems", () => {
  test("finds nothing in an installable build", () => {
    expect(findProblems(installableDist())).toEqual([]);
  });

  test("reports a missing service worker", () => {
    const dist = installableDist();
    dist.delete("sw.js");
    expect(findProblems(dist)).toEqual(["sw.js is missing"]);
  });

  test("reports an index.html that does not link the manifest", () => {
    const dist = installableDist();
    dist.set("index.html", "<title>Kushi</title>");
    expect(findProblems(dist)).toEqual(["index.html does not link manifest.webmanifest"]);
  });

  test("reports CSS in more than one file, whose order is not that of `pnpm dev`", () => {
    const dist = installableDist();
    dist.set("assets/styles-abc.css", ".text-field{}");
    expect(findProblems(dist)).toEqual([]);
    dist.set("assets/task-page-abc.css", ".edit-task-title{}");
    expect(findProblems(dist)).toEqual([
      "the CSS is in 2 files, not one (assets/styles-abc.css, assets/task-page-abc.css): their rules can come in another order than in `pnpm dev`",
    ]);
  });

  test("reports a theme_color in the manifest, which Android keeps under the app in dark mode too", () => {
    const dist = installableDist();
    dist.set("manifest.webmanifest", JSON.stringify({ ...manifest, theme_color: "#edebe7" }));
    expect(findProblems(dist)).toEqual([
      "manifest.webmanifest has a theme_color: Chrome on Android paints the navigation bar with it in dark mode too",
    ]);
  });

  test("reports a missing version.json, which the app reads to tell whether it is out of date", () => {
    const dist = installableDist();
    dist.delete("version.json");
    expect(findProblems(dist)).toEqual(["version.json is missing"]);
  });

  test("reports a version.json without a commit", () => {
    const dist = installableDist();
    dist.set("version.json", JSON.stringify({ commit: "" }));
    expect(findProblems(dist)).toEqual(["version.json has no commit"]);
  });

  test("reports a missing manifest", () => {
    const dist = installableDist();
    dist.delete("manifest.webmanifest");
    expect(findProblems(dist)).toEqual(["manifest.webmanifest is missing"]);
  });

  test("reports a manifest that is not JSON", () => {
    const dist = installableDist();
    dist.set("manifest.webmanifest", "{");
    expect(findProblems(dist)).toEqual(["manifest.webmanifest is not valid JSON"]);
  });

  test("reports manifest fields Chrome needs to offer installation", () => {
    const dist = installableDist();
    dist.set("manifest.webmanifest", JSON.stringify({ display: "browser" }));
    expect(findProblems(dist)).toEqual([
      "manifest.webmanifest has no name",
      "manifest.webmanifest has no start_url",
      'manifest.webmanifest display is "browser", not standalone',
      "manifest.webmanifest has no 192x192 icon",
      "manifest.webmanifest has no 512x512 icon",
    ]);
  });

  test("reports an icon the manifest names but the build does not contain", () => {
    const dist = installableDist();
    dist.delete("pwa-512.png");
    expect(findProblems(dist)).toEqual(["icon pwa-512.png is missing"]);
  });

  test("reports dev-only code in the bundle: the agents' kushiDevEditor or the editor's snapshot module", () => {
    const dist = installableDist();
    dist.set("assets/index-abc.js", "globalThis.kushiDevEditor=e");
    dist.set(
      "assets/snapshot-def.js",
      "`The editor's screen disagrees with its model in ${n} places:`",
    );
    expect(findProblems(dist)).toEqual([
      "assets/index-abc.js contains dev-only code (kushiDevEditor)",
      "assets/snapshot-def.js contains dev-only code (the editor's snapshot module)",
    ]);
  });

  test("reports the canvas's dev-only code: the agents' kushiDevCanvas or its snapshot module", () => {
    const dist = installableDist();
    dist.set("assets/index-abc.js", "globalThis.kushiDevCanvas=e");
    dist.set("assets/snapshot-def.js", "`the canvas on screen is not its model: ${e}`");
    expect(findProblems(dist)).toEqual([
      "assets/index-abc.js contains dev-only code (kushiDevCanvas)",
      "assets/snapshot-def.js contains dev-only code (the canvas's snapshot module)",
    ]);
  });

  test("does not look for dev-only code outside the JavaScript", () => {
    const dist = installableDist();
    dist.set("notes.txt", "kushiDevEditor");
    expect(findProblems(dist)).toEqual([]);
  });

  test("reports a build without the source map `pnpm diagnostics` reads stacks with", () => {
    const dist = installableDist();
    dist.delete("assets/index-abc.js.map");
    expect(findProblems(dist)).toEqual(["assets/index-abc.js has no source map"]);
  });

  test("reports a source map the service worker precaches", () => {
    const dist = installableDist();
    dist.set("sw.js", 'precacheAndRoute([{url:"assets/index-abc.js.map",revision:null}])');
    expect(findProblems(dist)).toEqual(["sw.js precaches a source map (assets/index-abc.js.map)"]);
  });

  test("reports a build without the app's Content-Security-Policy", () => {
    const dist = installableDist();
    dist.delete("_headers");
    expect(findProblems(dist)).toEqual([
      "_headers gives the app no Content-Security-Policy (scripts/app-csp.ts)",
    ]);
  });

  test("reports a policy kept for some paths only", () => {
    const dist = installableDist();
    dist.set("_headers", cspHeaders(INDEX_HTML).replace("/*", "/index.html"));
    expect(findProblems(dist)).toEqual([
      "_headers gives the app no Content-Security-Policy (scripts/app-csp.ts)",
    ]);
  });

  test("reports an inline script changed after the policy was made: the browser would not run it", () => {
    const dist = installableDist();
    dist.set("index.html", INDEX_HTML.replace("applyTheme()", "applyOtherTheme()"));
    expect(findProblems(dist)).toEqual([
      expect.stringMatching(
        /^_headers does not allow an inline script of index\.html: its script-src has no 'sha256-.+'$/,
      ),
    ]);
  });

  test("reports a policy that lets any inline script run", () => {
    const dist = installableDist();
    dist.set(
      "_headers",
      cspHeaders(INDEX_HTML).replaceAll("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
    );
    expect(findProblems(dist)).toEqual(["_headers allows 'unsafe-inline' in script-src"]);
  });

  test("reports a page policy without Trusted Types, or with a policy of someone else's allowed", () => {
    const dist = installableDist();
    dist.set(
      "_headers",
      cspHeaders(INDEX_HTML).replace("; require-trusted-types-for 'script'", ""),
    );
    expect(findProblems(dist)).toEqual([
      "_headers does not turn on Trusted Types for the app: no require-trusted-types-for 'script'",
    ]);
    dist.set(
      "_headers",
      cspHeaders(INDEX_HTML).replace("trusted-types default", "trusted-types default other"),
    );
    expect(findProblems(dist)).toEqual([
      "_headers lets others make Trusted Types policies: its trusted-types is not just `default`",
    ]);
  });

  test("reports a service worker whose policy is not the page's without Trusted Types", () => {
    const dist = installableDist();
    const problem =
      "_headers does not give sw.js the page's policy without Trusted Types (scripts/app-csp.ts says why): a new version might not install";
    const headers = cspHeaders(INDEX_HTML);
    const at = headers.indexOf("/sw.js");
    const [page, worker] = [headers.slice(0, at), headers.slice(at)];
    for (const wrong of [
      "",
      // Both policies would apply.
      worker.replace("  ! Content-Security-Policy\n", ""),
      worker.replace(/ {2}Content-Security-Policy: .*\n/, ""),
      worker.replace("script-src 'self'", "script-src 'self' https:"),
      page.replace("/*\n", "/sw.js\n  ! Content-Security-Policy\n"),
    ]) {
      dist.set("_headers", page + wrong);
      expect(findProblems(dist)).toEqual([problem]);
    }
  });

  test("reports a line of _headers longer than Cloudflare reads", () => {
    const dist = installableDist();
    dist.set(
      "_headers",
      cspHeaders(INDEX_HTML).replaceAll("img-src", `img-src ${"x".repeat(2000)}`),
    );
    expect(findProblems(dist)).toEqual([
      "_headers has a line longer than the 2000 characters Cloudflare allows",
    ]);
  });
});
