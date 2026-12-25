// Gives the app its translations, one file for each language, which only a
// device that uses it downloads: `/translations/<language>/<hash>.json`. The
// app finds them through `virtual:kushi-translations`, index.html and the
// service worker through the scripts in boot-scripts.ts. English is in the code.
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Plugin } from "vite";
import { languages, SOURCE_LANGUAGE } from "../../packages/core/src/lib/i18n/index.ts";
import {
  LANGUAGE_KEY,
  languageScript,
  serviceWorkerScript,
  type TranslationFiles,
  TRANSLATIONS_CACHE,
} from "../../scripts/translations/boot-scripts.ts";
import { ROOT, textsOf, TRANSLATIONS } from "../../scripts/translations/files.ts";

const MODULE = "virtual:kushi-translations";

/** Where index.html has the script: before the styles, which would hold it up. */
const PLACE = "<!--kushi:language-->";

const hashOf = (text: string): string =>
  createHash("sha256").update(text).digest("base64url").slice(0, 10);

/** The app's texts in `language`, as its file has them. */
const bodyOf = (language: string): string => JSON.stringify(textsOf(language, "web"));

const translated = languages.filter((language) => language !== SOURCE_LANGUAGE);

/** Each language with what `pathOf` gives for it, English with null. */
const filesFrom = (pathOf: (language: string) => string): TranslationFiles =>
  Object.fromEntries(
    languages.map((language) => [language, language === SOURCE_LANGUAGE ? null : pathOf(language)]),
  );

/** What `pnpm dev` and the tests load: read anew each time, so without a hash. */
const DEV_FILES = filesFrom((language) => `/translations/${language}/dev.json`);

type Built = {
  readonly files: TranslationFiles;
  /** What goes in the build, by its path there. */
  readonly assets: ReadonlyMap<string, string>;
  /** The service worker's part of it all, by its path. */
  readonly worker: string;
};

const built = (): Built => {
  const bodies = new Map<string, string>(
    translated.map((language) => [language, bodyOf(language)]),
  );
  const files = filesFrom(
    (language) => `/translations/${language}/${hashOf(bodies.get(language) ?? "")}.json`,
  );
  const script = serviceWorkerScript(files);
  const worker = `/translations/worker-${hashOf(script)}.js`;
  const assets = new Map([
    ...translated.map(
      (language) => [(files[language] ?? "").slice(1), bodies.get(language) ?? ""] as const,
    ),
    [worker.slice(1), script] as const,
  ]);
  return { files, assets, worker };
};

/** `code` with every `about: "…"` in it blanked out, each line and column where it was. */
const withoutNotes = (code: string, notes: readonly (readonly [number, number])[]): string =>
  notes.reduce(
    (left, [start, end]) =>
      left.slice(0, start) + left.slice(start, end).replace(/[^\n]/g, " ") + left.slice(end),
    code,
  );

/**
 * The plugin, and the script the service worker has to import (vite-plugin-pwa's
 * `importScripts`).
 */
export const translations = (): { readonly plugins: Plugin[]; readonly worker: string } => {
  const build = built();
  let isBuild = false;
  const plugin: Plugin = {
    name: "kushi:translations",
    configResolved: (config) => {
      isBuild = config.command === "build";
    },
    resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
    load: (id) =>
      id === `\0${MODULE}`
        ? [
            `export const translationFiles = ${JSON.stringify(isBuild ? build.files : DEV_FILES)};`,
            `export const TRANSLATIONS_CACHE = ${JSON.stringify(TRANSLATIONS_CACHE)};`,
            `export const LANGUAGE_KEY = ${JSON.stringify(LANGUAGE_KEY)};`,
          ].join("\n")
        : undefined,
    transformIndexHtml(html) {
      if (!html.includes(PLACE)) {
        // Vitest's own pages come through here as well.
        if (isBuild) this.error(`index.html has no ${PLACE}.`);
        return undefined;
      }
      const script = languageScript(isBuild ? build.files : DEV_FILES);
      // A function, as `$` in the script would mean something in a string.
      return html.replace(PLACE, () => `<script>${script}</script>`);
    },
    generateBundle() {
      for (const [fileName, source] of build.assets) {
        this.emitFile({ type: "asset", fileName, source });
      }
    },
    configureServer: (server) => {
      server.watcher.add(join(ROOT, TRANSLATIONS));
      server.watcher.on("change", (path) => {
        if (path.startsWith(join(ROOT, TRANSLATIONS))) server.ws.send({ type: "full-reload" });
      });
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split("?")[0];
        const language = translated.find((each) => DEV_FILES[each] === path);
        if (language === undefined) {
          next();
          return;
        }
        response.setHeader("content-type", "application/json");
        response.end(bodyOf(language));
      });
    },
  };
  /** `about` is for who translates: nobody who runs the app needs it. */
  const dropNotes: Plugin = {
    name: "kushi:drop-message-notes",
    apply: "build",
    // Once the types are gone.
    enforce: "post",
    transform: {
      filter: { id: /\.messages\.ts$/ },
      handler(code) {
        const notes: [number, number][] = [];
        const visit = (node: unknown): void => {
          if (typeof node !== "object" || node === null) return;
          if (isNote(node)) {
            const comma = /^\s*,/.exec(code.slice(node.end))?.[0].length ?? 0;
            notes.push([node.start, node.end + comma]);
            return;
          }
          for (const child of Object.values(node)) visit(child);
        };
        visit(this.parse(code));
        // Nothing has moved, so the map stays as it is.
        return { code: withoutNotes(code, notes), map: null };
      },
    },
  };
  return { plugins: [plugin, dropNotes], worker: build.worker };
};

/** Whether `node` is the property `about: "…"`. */
const isNote = (node: object): node is { readonly start: number; readonly end: number } => {
  if (!("type" in node && node.type === "Property" && "key" in node && "value" in node)) {
    return false;
  }
  const { key, value } = node;
  return (
    typeof key === "object" &&
    key !== null &&
    "name" in key &&
    key.name === "about" &&
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "Literal"
  );
};
