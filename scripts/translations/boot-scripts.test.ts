// The scripts are run as they are written into the build, in a page and a
// service worker made up here.
import { runInNewContext } from "node:vm";
import { describe, expect, test, vi } from "vitest";
import { chooseLanguage, languages } from "../../packages/core/src/lib/i18n/index.ts";
import { languageScript, serviceWorkerScript, type TranslationFiles } from "./boot-scripts.ts";

const FILES: TranslationFiles = {
  en: null,
  "zh-Hant": "/translations/zh-Hant/new.json",
  ja: "/translations/ja/new.json",
};

/** A page in a browser that prefers `preferred`, after index.html's script has run. */
const pageIn = (
  preferred: readonly string[],
  {
    stored = null,
    files = FILES,
    kept,
  }: {
    /** "blocked" for a browser that keeps nothing. */
    readonly stored?: string | null;
    readonly files?: TranslationFiles;
    /** What this device has kept of the file asked for. */
    readonly kept?: string;
  } = {},
) => {
  const documentElement = { lang: "" };
  const fetched = vi.fn<(file: string) => Promise<string>>(async (file) => `the server's ${file}`);
  const page = {
    navigator: { languages: preferred },
    document: { documentElement },
    localStorage: {
      getItem: (key: string) => {
        if (stored === "blocked") throw new Error("storage is blocked");
        return key === "kushi-language" ? stored : null;
      },
    },
    caches: { match: async () => kept },
    fetch: fetched,
  };
  const context: typeof page & {
    kushiTranslations?: { readonly file: string; readonly response: Promise<unknown> };
  } = page;
  runInNewContext(languageScript(files), context);
  return { lang: documentElement.lang, asked: context.kushiTranslations, fetched };
};

describe("index.html's script", () => {
  test.each([
    [["fr-FR", "fr"]],
    [["zh-CN", "en"]],
    [["zh-Hant-HK"]],
    [["ja"]],
    [["fr", "ja-JP", "zh"]],
    [["en-US"]],
    [[]],
  ])("comes to the same language as the app for a browser in %j", (preferred) => {
    expect(pageIn(preferred).lang).toBe(chooseLanguage(preferred));
  });

  test("has the language chosen on this device before the browser's, if there is still one", () => {
    expect(pageIn(["zh-TW"], { stored: "ja" }).lang).toBe("ja");
    expect(pageIn(["zh-TW"], { stored: "en" }).lang).toBe("en");
    expect(pageIn(["zh-TW"], { stored: "tlh" }).lang).toBe("zh-Hant");
    expect(pageIn(["zh-TW"], { stored: "toString" }).lang).toBe("zh-Hant");
    expect(pageIn(["zh-TW"], { stored: "blocked" }).lang).toBe("zh-Hant");
  });

  test("asks for the translations at once, for those on this device first", async () => {
    const fresh = pageIn(["ja"]);
    expect(fresh.asked?.file).toBe(FILES["ja"]);
    expect(await fresh.asked?.response).toBe("the server's /translations/ja/new.json");
    const kept = pageIn(["ja"], { kept: "this device's" });
    expect(await kept.asked?.response).toBe("this device's");
    expect(kept.fetched).not.toHaveBeenCalled();
  });

  test("asks for nothing in English, which is in the code", () => {
    expect(pageIn(["en"]).asked).toBeUndefined();
  });

  test("knows a language added to the list", () => {
    const files = { ...FILES, fr: "/translations/fr/new.json" };
    const page = pageIn(["fr-CA"], { files });
    expect(page.lang).toBe("fr");
    expect(page.asked?.file).toBe("/translations/fr/new.json");
  });

  test("the made-up files are of the languages there are", () => {
    expect(Object.keys(FILES)).toEqual(languages);
  });
});

type Request = { readonly url: string };
type Lifecycle = { readonly waitUntil: (work: Promise<unknown>) => void };

const ORIGIN = "https://kushi.test";
const json = (body: string) => ({
  ok: true,
  headers: new Headers({ "content-type": "application/json" }),
  body,
});

/** A new version's service worker, on a device that has kept the files at `kept`. */
const workerWith = (
  kept: readonly string[],
  {
    preferred = ["en"],
    answer = async (file: string): Promise<unknown> => json(file),
  }: {
    readonly preferred?: readonly string[];
    readonly answer?: (file: string) => Promise<unknown>;
  } = {},
) => {
  const cache = new Map<string, unknown>(kept.map((path) => [path, json(path)]));
  const listeners = new Map<string, (event: Lifecycle) => void>();
  runInNewContext(serviceWorkerScript(FILES), {
    URL,
    AbortSignal,
    navigator: { languages: preferred },
    self: {
      addEventListener: (type: string, listener: (event: Lifecycle) => void) =>
        listeners.set(type, listener),
    },
    caches: {
      open: async () => ({
        keys: async () => [...cache.keys()].map((path) => ({ url: ORIGIN + path })),
        match: async (path: string) => cache.get(path),
        put: async (path: string, response: unknown) => cache.set(path, response),
        delete: async ({ url }: Request) => cache.delete(new URL(url).pathname),
      }),
    },
    fetch: answer,
  });
  const on = async (type: string) => {
    const work: Promise<unknown>[] = [];
    listeners.get(type)?.({ waitUntil: (each) => work.push(each) });
    await Promise.all(work);
  };
  /** What the version before does while this one waits. */
  const keep = (path: string) => cache.set(path, json(path));
  return { on, keep, kept: () => [...cache.keys()].toSorted() };
};

const OLD_JA = "/translations/ja/old.json";
const NEW_JA = "/translations/ja/new.json";
const NEW_ZH = "/translations/zh-Hant/new.json";

describe("the service worker of a new version", () => {
  test("has its translations of the languages used here before it may take over, and of no other", async () => {
    const worker = workerWith([OLD_JA]);
    await worker.on("install");
    // The version before may still be running, on the old one.
    expect(worker.kept()).toEqual([NEW_JA, OLD_JA]);
    await worker.on("activate");
    expect(worker.kept()).toEqual([NEW_JA]);
  });

  test("has the browser's language on a device that has kept none yet", async () => {
    const worker = workerWith([], { preferred: ["zh-CN"] });
    await worker.on("install");
    expect(worker.kept()).toEqual([NEW_ZH]);
  });

  test("has the language chosen while it waited too, but takes over without it", async () => {
    const worker = workerWith([]);
    await worker.on("install");
    worker.keep(OLD_JA);
    await worker.on("activate");
    expect(worker.kept()).toEqual([NEW_JA]);

    const offline = workerWith([], { answer: () => Promise.reject(new TypeError("offline")) });
    await offline.on("install");
    offline.keep(OLD_JA);
    await offline.on("activate");
    expect(offline.kept()).toEqual([]);
  });

  test("keeps nothing where the interface is in English", async () => {
    const worker = workerWith([]);
    await worker.on("install");
    expect(worker.kept()).toEqual([]);
  });

  test("asks for none again whose translations are the same as before", async () => {
    const answer = vi.fn<(file: string) => Promise<unknown>>();
    const worker = workerWith([NEW_JA], { answer });
    await worker.on("install");
    expect(answer).not.toHaveBeenCalled();
  });

  test.each([
    ["the device goes offline", "offline", () => Promise.reject(new TypeError("offline"))],
    [
      "the file is not there, and the app's page comes instead",
      "ja/new.json is not there",
      async () => ({ ok: true, headers: new Headers({ "content-type": "text/html" }) }),
    ],
  ])("is not installed when %s", async (_what, said, answer) => {
    const worker = workerWith([OLD_JA], { answer });
    await expect(worker.on("install")).rejects.toThrow(said);
    expect(worker.kept()).toEqual([OLD_JA]);
  });
});
