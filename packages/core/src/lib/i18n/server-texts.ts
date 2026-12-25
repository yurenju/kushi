// The server's translations. All of them are in the Worker, which has no
// files to read: esbuild (wrangler) and Vite both put in every file a path
// like the one below can name, so a new language needs nothing here.
import { isTranslated, type Language, type Loaded, textsIn } from "./index.ts";
import { isRecord } from "../record/index.ts";

const load = async (language: Language, areas: readonly string[]): Promise<Loaded> => {
  if (!isTranslated(language)) return { language, texts: {} };
  const texts = await Promise.all(
    areas.map(async (area) => {
      const file: unknown = await import(`../../translations/${language}/server/${area}.json`);
      return [area, textsIn(isRecord(file) ? file["default"] : undefined)] as const;
    }),
  );
  return { language, texts: Object.fromEntries(texts) };
};

const loaded = new Map<string, Promise<Loaded>>();

/** What the server shows in `language`, in the `areas` it has. */
export const serverTexts = (language: Language, areas: readonly string[]): Promise<Loaded> => {
  const key = [language, ...areas].join(" ");
  const loading = loaded.get(key) ?? load(language, areas);
  loaded.set(key, loading);
  return loading;
};
