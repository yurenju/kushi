import { translationFiles, TRANSLATIONS_CACHE } from "virtual:kushi-translations";
import { isTexts, type Language, type Texts } from "@kushi/core/lib/i18n/index.ts";
import { type AsyncResult, fail, fromPromise, gen } from "@kushi/core/lib/result/index.ts";

/** Kushi's server could not be reached, and this device does not have them. */
export class TranslationsUnreachable {
  readonly _tag = "TranslationsUnreachable";
  constructor(readonly cause: unknown) {}
}

/** The server has no such file, or not as it should be: a newer version than this one is deployed. */
export class TranslationsGone {
  readonly _tag = "TranslationsGone";
}

/** The Cache Storage could not be used: this device cannot keep them. */
class CacheUnavailable {
  readonly _tag = "CacheUnavailable";
  constructor(readonly cause: unknown) {}
}

export type Downloaded = {
  readonly texts: Texts;
  /** Keeps them on this device, for when it is offline. Never fails: a device that cannot is only not offline. */
  readonly keep: () => Promise<void>;
};

/** The one kept on this device, or else the server's. */
const read = async (file: string): Promise<Response> => {
  const kept = await fromPromise(
    () => caches.match(file),
    (cause) => new CacheUnavailable(cause),
  );
  return (kept._tag === "Ok" ? kept.value : undefined) ?? fetch(file);
};

/** Keeps them where the service worker brings them up to date with each new version (scripts/translations/boot-scripts.ts). */
const keep = async (file: string, body: string): Promise<void> => {
  // `pnpm dev` serves them as they are now, at an address that never changes.
  if (import.meta.env.MODE === "development") return;
  await fromPromise(
    async () => {
      const cache = await caches.open(TRANSLATIONS_CACHE);
      if ((await cache.match(file)) !== undefined) return;
      const headers = { "content-type": "application/json" };
      await cache.put(file, new Response(body, { headers }));
    },
    (cause) => new CacheUnavailable(cause),
  );
};

/**
 * The translations of `language`, from this device or the server; English,
 * which is in the code, needs none. `early` is what index.html has asked for.
 */
export const downloadTranslations = (
  language: Language,
  early?: { readonly file: string; readonly response: Promise<Response> },
): AsyncResult<Downloaded, TranslationsUnreachable | TranslationsGone> =>
  gen(async function* () {
    const file = translationFiles[language];
    if (file === null) return { texts: {}, keep: async () => {} };
    const unreachable = (cause: unknown) => new TranslationsUnreachable(cause);
    const response = yield* await fromPromise(
      () => (early?.file === file ? early.response : read(file)),
      unreachable,
    );
    const body = yield* await fromPromise(() => response.text(), unreachable);
    // A file that is not there comes as the app's page, which is no JSON.
    const texts = yield* await fromPromise(
      async (): Promise<unknown> => (response.ok ? JSON.parse(body) : undefined),
      () => new TranslationsGone(),
    );
    if (!isTexts(texts)) return yield* fail(new TranslationsGone());
    return { texts, keep: () => keep(file, body) };
  });
