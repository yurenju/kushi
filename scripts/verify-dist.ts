// `node scripts/verify-dist.ts [dir]`: checks that `vite build` produced an
// installable PWA, with a web app manifest and a service worker, plus the
// version.json the app reads to tell whether it is out of date. CI runs it
// after `pnpm build`, before deploying. Installing and going offline are
// checked by hand (see issue #7).
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

/** Files in the build output: path relative to `dist/` → contents as text. */
export type DistFiles = ReadonlyMap<string, string>;

const MANIFEST = "manifest.webmanifest";
const VERSION = "version.json";
const REQUIRED_ICON_SIZES = ["192x192", "512x512"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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

/** What keeps the build from being an installable PWA; empty when nothing does. */
export const findProblems = (files: DistFiles): readonly string[] => {
  const problems: string[] = [];
  const html = files.get("index.html") ?? "";
  if (!/<link[^>]*rel="manifest"[^>]*href="\/manifest\.webmanifest"/.test(html)) {
    problems.push(`index.html does not link ${MANIFEST}`);
  }
  if (!files.has("sw.js")) problems.push("sw.js is missing");
  return [...problems, ...manifestProblems(files), ...versionProblems(files)];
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
  const dir = process.argv[2] ?? "dist";
  const problems = findProblems(await readDist(dir));
  if (problems.length === 0) {
    process.stdout.write(`${dir} is an installable PWA\n`);
    return;
  }
  process.stderr.write(`${problems.map((problem) => `✗ ${problem}`).join("\n")}\n`);
  process.exitCode = 1;
};

if (import.meta.main) await main();
