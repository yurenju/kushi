// How the app comes to its language as it starts: index.html has put it on
// the page and asked for its translations already.
import { TRANSLATIONS_CACHE, translationFiles } from "virtual:kushi-translations";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startLanguage } from "./start-language.ts";

const file = translationFiles.ja ?? "";
const texts = { settings: { title: "設定" } };

/** What this device keeps for offline use. */
const kept = async (): Promise<unknown> => (await caches.match(file))?.json();

/** index.html has put `language` on the page and been answered with `response`. */
const pageAsked = (language: string, response: Promise<Response>) => {
  document.documentElement.lang = language;
  globalThis.kushiTranslations = { file, response };
};

beforeEach(() => caches.delete(TRANSLATIONS_CACHE));
afterEach(() => {
  globalThis.kushiTranslations = undefined;
  vi.restoreAllMocks();
});

test("takes what index.html asked for, asks for nothing again, and keeps it for when it is offline", async () => {
  const fetched = vi.spyOn(window, "fetch");
  pageAsked("ja", Promise.resolve(Response.json(texts)));
  expect(await startLanguage()).toEqual({ language: "ja", texts });
  expect(fetched).not.toHaveBeenCalled();
  await expect.poll(kept).toEqual(texts);
});

test("starts in English when there is nothing to translate", async () => {
  document.documentElement.lang = "en";
  expect(await startLanguage()).toEqual({ language: "en", texts: {} });
});

test.each([
  ["the device is offline", () => Promise.reject(new TypeError("offline"))],
  ["the server fails", async () => new Response("", { status: 500 })],
  ["the app's page comes instead", async () => new Response("<!doctype html>")],
  ["the file is not translations", async () => Response.json({ settings: ["設定"] })],
])("starts in English, and keeps nothing, when %s", async (_what, answer) => {
  pageAsked("ja", answer());
  expect(await startLanguage()).toEqual({ language: "en", texts: {} });
  expect(await kept()).toBeUndefined();
});

test("does not wait for ever: it starts in English, and has them the next time", async () => {
  const late = Promise.withResolvers<Response>();
  pageAsked("ja", late.promise);
  expect(await startLanguage(10)).toEqual({ language: "en", texts: {} });
  late.resolve(Response.json(texts));
  await expect.poll(kept).toEqual(texts);
});
