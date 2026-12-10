import { describe, expect, test } from "vitest";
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

const installableDist = (): Map<string, string> =>
  new Map([
    [
      "index.html",
      '<link rel="manifest" href="/manifest.webmanifest"><script id="vite-plugin-pwa:register-sw" src="/registerSW.js"></script>',
    ],
    ["manifest.webmanifest", JSON.stringify(manifest)],
    ["registerSW.js", "navigator.serviceWorker.register('/sw.js')"],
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

  test("reports an index.html that does not link the manifest or register the service worker", () => {
    const dist = installableDist();
    dist.set("index.html", "<title>Kushi</title>");
    expect(findProblems(dist)).toEqual([
      "index.html does not link manifest.webmanifest",
      "index.html does not load registerSW.js",
    ]);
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
});
