// The `translations` step of `pnpm check`: every message of the interface is
// there in every language, and translated from the English of now. The rules
// are in rules.ts; docs/agents/coding-standards.md (介面文字) explains them.
import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isText } from "../../packages/core/src/lib/i18n/index.ts";
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { type App, ROOT, TRANSLATIONS } from "./files.ts";
import { type Area, type Defined, findProblems, pageProblems } from "./rules.ts";

/** The app's page. */
const PAGE = "apps/web/index.html";
const SUFFIX = ".messages.ts";

const isDefined = (value: unknown): value is Defined & { readonly area: string } =>
  isRecord(value) &&
  typeof value["area"] === "string" &&
  typeof value["about"] === "string" &&
  isText(value["en"]);

/** The messages `file` exports, or what keeps them from being read. */
const readArea = async (file: string, app: App): Promise<Area | string> => {
  let exported: unknown;
  try {
    exported = await import(pathToFileURL(join(ROOT, file)).href);
  } catch (error) {
    return `${file}: this could not be loaded in Node. Have it import nothing but defineMessages, from @kushi/core/lib/i18n/index.ts. (${String(error)})`;
  }
  const area = basename(file, SUFFIX);
  const exports = isRecord(exported) ? Object.values({ ...exported }).filter(isRecord) : [];
  const [messages] = exports;
  if (messages === undefined || exports.length > 1) {
    return `${file}: export one thing, what defineMessages("${area}", { … }) gives.`;
  }
  const defined = Object.entries(messages).flatMap(([name, message]) =>
    isDefined(message) ? [[name, message] as const] : [],
  );
  if (defined.length === 0 || defined.length < Object.keys(messages).length) {
    return `${file}: export only what defineMessages("${area}", { … }) gives, with a message in it.`;
  }
  if (defined.some(([, message]) => message.area !== area)) {
    return `${file}: name the area as the file: defineMessages("${area}", { … }).`;
  }
  return { area, app, file, messages: new Map(defined) };
};

const slashed = (path: string): string => path.split(sep).join("/");

/** Messages defined in any other file would never be checked. */
const strayDefinitions = (files: readonly string[]): readonly string[] =>
  files
    .filter((file) => !file.endsWith(SUFFIX) && !file.includes(".test."))
    .filter((file) => /\bdefineMessages\(/.test(readFileSync(join(ROOT, file), "utf8")))
    .map(
      (file) =>
        `${file}: define messages in a file called <area>${SUFFIX}; only those are checked.`,
    );

const main = async (): Promise<void> => {
  const code = globSync("apps/{web,server}/src/**/*.{ts,tsx}", { cwd: ROOT })
    .map(slashed)
    .toSorted();
  const read = await Promise.all(
    code
      .filter((file) => file.endsWith(SUFFIX))
      .map((file) => readArea(file, file.startsWith("apps/server/") ? "server" : "web")),
  );
  const folder = join(ROOT, TRANSLATIONS);
  const files = existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
    : [];
  const problems = [
    ...strayDefinitions(code),
    ...pageProblems(PAGE, readFileSync(join(ROOT, PAGE), "utf8")),
    ...read.filter((each) => typeof each === "string"),
    ...findProblems({
      areas: read.filter((each) => typeof each !== "string"),
      files: new Map(
        files.map((file) => [slashed(file.slice(folder.length + 1)), readFileSync(file, "utf8")]),
      ),
    }),
  ];
  if (problems.length === 0) return;
  console.error(
    [...problems, "", "docs/agents/coding-standards.md (介面文字) explains the rules."].join("\n"),
  );
  process.exitCode = 1;
};

if (import.meta.main) await main();
