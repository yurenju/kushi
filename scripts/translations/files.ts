// Where the translations are, and what is in a file of them. One folder for
// each language in packages/core/src/translations/, in it one for each app,
// in it one JSON file for each area:
//   ja/guide.md
//   ja/web/settings.json    { "title": { "from": "Settings", "text": "設定" } }
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Texts, textsIn } from "../../packages/core/src/lib/i18n/index.ts";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** From the repo's root, as messages name it. */
export const TRANSLATIONS = "packages/core/src/translations";

/** What has messages of its own, by its folder in apps/. */
export type App = "web" | "server";

/** What `app` shows in `language`. */
export const textsOf = (language: string, app: App, translations = TRANSLATIONS): Texts => {
  const folder = join(ROOT, translations, language, app);
  const areas = readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .toSorted();
  return Object.fromEntries(
    areas.map((file) => [
      basename(file, ".json"),
      textsIn(JSON.parse(readFileSync(join(folder, file), "utf8"))),
    ]),
  );
};
