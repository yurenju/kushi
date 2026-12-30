// `node scripts/verify-dist.ts [dir]` (apps/web/dist by default): checks that
// `vite build` produced an installable PWA, with a web app manifest and a
// service worker, plus the version.json the app reads to tell whether it is
// out of date, and that no
// dev-only code made it into the JavaScript (the agents' kushiDevEditor and
// the editor's snapshot module, see docs/agents/testing.md), and that its
// source maps are there but not precached, and that `_headers` has the app's
// Content-Security-Policy, allowing the inline scripts of index.html by their
// hashes (scripts/app-csp.ts), and that its CSS is in one file. CI runs it
// after `pnpm build`, before deploying. Installing and going offline are
// checked by hand (see issue #7).
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { inlineScriptHashes } from "./app-csp.ts";
import { isRecord } from "../packages/core/src/lib/record/index.ts";

/** Files in the build output: path relative to `apps/web/dist/` → contents as text. */
export type DistFiles = ReadonlyMap<string, string>;

const MANIFEST = "manifest.webmanifest";
const VERSION = "version.json";
const REQUIRED_ICON_SIZES = ["192x192", "512x512"] as const;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const nonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

const manifestProblems = (files: DistFiles): readonly string[] => {
  const text = files.get(MANIFEST);
  if (text === undefined) return [`${MANIFEST} is missing`];
  const manifest = parseJson(text);
  if (!isRecord(manifest)) return [`${MANIFEST} is not valid JSON`];

  const problems: string[] = [];
  if (!nonEmptyString(manifest["name"])) problems.push(`${MANIFEST} has no name`);
  if (!nonEmptyString(manifest["start_url"])) problems.push(`${MANIFEST} has no start_url`);
  if (manifest["display"] !== "standalone") {
    problems.push(`${MANIFEST} display is ${JSON.stringify(manifest["display"])}, not standalone`);
  }

  // One colour for light and dark: a manifest has no way to name a second.
  if (manifest["theme_color"] !== undefined) {
    problems.push(
      `${MANIFEST} has a theme_color: Chrome on Android paints the navigation bar with it in dark mode too`,
    );
  }

  const icons = Array.isArray(manifest["icons"]) ? manifest["icons"].filter(isRecord) : [];
  for (const size of REQUIRED_ICON_SIZES) {
    if (!icons.some((icon) => icon["sizes"] === size)) {
      problems.push(`${MANIFEST} has no ${size} icon`);
    }
  }
  for (const icon of icons) {
    const src = icon["src"];
    if (nonEmptyString(src) && !files.has(src.replace(/^\//, ""))) {
      problems.push(`icon ${src} is missing`);
    }
  }
  return problems;
};

const versionProblems = (files: DistFiles): readonly string[] => {
  const text = files.get(VERSION);
  if (text === undefined) return [`${VERSION} is missing`];
  const version = parseJson(text);
  if (!isRecord(version) || !nonEmptyString(version["commit"])) return [`${VERSION} has no commit`];
  return [];
};

/**
 * Text only dev-only code holds, with what it is: the globals the app gives
 * agents under `pnpm dev`, and the messages `formatMismatches` in
 * apps/web/src/editor/view/snapshot.ts and `canvasMismatchText` in
 * apps/web/src/app/canvas/snapshot.ts write, which minifying leaves as they are.
 */
const DEV_ONLY_MARKERS: readonly (readonly [string, string])[] = [
  ["kushiDevEditor", "kushiDevEditor"],
  ["disagrees with its model", "the editor's snapshot module"],
  ["kushiDevCanvas", "kushiDevCanvas"],
  ["the canvas on screen is not its model", "the canvas's snapshot module"],
];

const devOnlyProblems = (files: DistFiles): readonly string[] =>
  [...files]
    .filter(([path]) => path.endsWith(".js"))
    .flatMap(([path, text]) =>
      DEV_ONLY_MARKERS.filter(([marker]) => text.includes(marker)).map(
        ([, what]) => `${path} contains dev-only code (${what})`,
      ),
    );

/**
 * `pnpm diagnostics` reads stacks with the deployed source maps, and nobody
 * else needs them: a device does not keep them for offline use.
 */
const sourceMapProblems = (files: DistFiles): readonly string[] => {
  const entries = (files.get("index.html") ?? "").matchAll(/<script[^>]*\ssrc="\/([^"]+\.js)"/g);
  const missing = [...entries].flatMap(([, entry]) =>
    entry === undefined || files.has(`${entry}.map`) ? [] : [`${entry} has no source map`],
  );
  const precached = (files.get("sw.js") ?? "").matchAll(/["']([^"'\s]+\.map)["']/g);
  return [
    ...missing,
    ...[...precached].map(([, path]) => `sw.js precaches a source map (${path})`),
  ];
};

/**
 * Two rules of the same specificity: the later one wins. In one file they are
 * in the order `pnpm dev` and the tests load them (`build` in
 * apps/web/vite.config.ts); in several, in the order the files are linked.
 */
const cssProblems = (files: DistFiles): readonly string[] => {
  const css = [...files.keys()].filter((path) => path.endsWith(".css"));
  return css.length > 1
    ? [
        `the CSS is in ${css.length} files, not one (${css.join(", ")}): their rules can come in another order than in \`pnpm dev\``,
      ]
    : [];
};

/** The sources `script-src` allows on every path; undefined without a policy that says. */
const scriptSources = (headers: string): readonly string[] | undefined => {
  const policy = /^\/\*\n(?:[ \t]+.*\n)*?[ \t]+Content-Security-Policy:(.*)$/m.exec(headers)?.[1];
  return policy
    ?.split(";")
    .map((directive) => directive.trim().split(/\s+/))
    .find(([name]) => name === "script-src")
    ?.slice(1);
};

/** https://developers.cloudflare.com/workers/static-assets/headers/ */
const MAX_HEADERS_LINE = 2000;

const cspProblems = (files: DistFiles): readonly string[] => {
  const headers = files.get("_headers") ?? "";
  const sources = scriptSources(headers);
  if (sources === undefined) {
    return ["_headers gives the app no Content-Security-Policy (scripts/app-csp.ts)"];
  }
  return [
    ...(headers.split("\n").some((line) => line.length > MAX_HEADERS_LINE)
      ? [`_headers has a line longer than the ${MAX_HEADERS_LINE} characters Cloudflare allows`]
      : []),
    ...(sources.includes("'unsafe-inline'")
      ? ["_headers allows 'unsafe-inline' in script-src"]
      : []),
    ...inlineScriptHashes(files.get("index.html") ?? "")
      .filter((hash) => !sources.includes(hash))
      .map(
        (hash) =>
          `_headers does not allow an inline script of index.html: its script-src has no ${hash}`,
      ),
  ];
};

/**
 * What keeps the build from being an installable PWA, or puts dev-only code
 * in it, or gets its source maps, its Content-Security-Policy or the order of its CSS wrong; empty when nothing does.
 */
export const findProblems = (files: DistFiles): readonly string[] => {
  const problems: string[] = [];
  const html = files.get("index.html") ?? "";
  if (!/<link[^>]*rel="manifest"[^>]*href="\/manifest\.webmanifest"/.test(html)) {
    problems.push(`index.html does not link ${MANIFEST}`);
  }
  if (!files.has("sw.js")) problems.push("sw.js is missing");
  return [
    ...problems,
    ...manifestProblems(files),
    ...versionProblems(files),
    ...devOnlyProblems(files),
    ...sourceMapProblems(files),
    ...cspProblems(files),
    ...cssProblems(files),
  ];
};

const readDist = async (dir: string): Promise<DistFiles> => {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(relative(dir, path), await readFile(path, "utf8"));
  }
  return files;
};

const main = async (): Promise<void> => {
  const dir = process.argv[2] ?? "apps/web/dist";
  const problems = findProblems(await readDist(dir));
  if (problems.length === 0) {
    process.stdout.write(
      `${dir} is an installable PWA with a Content-Security-Policy and without dev-only code\n`,
    );
    return;
  }
  process.stderr.write(`${problems.map((problem) => `✗ ${problem}`).join("\n")}\n`);
  process.exitCode = 1;
};

if (import.meta.main) await main();
