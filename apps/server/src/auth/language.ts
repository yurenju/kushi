// The interface language (介面語言) of the server's own pages, for one request:
// what the app that opened the page says it is in, or else the browser's.
import {
  acceptedLanguages,
  chooseLanguage,
  createTranslator,
  type Language,
  LANGUAGE_PARAMETER,
  languages,
  matchLanguage,
  type Text,
  type Translator,
} from "@kushi/core/lib/i18n/index.ts";
import { serverTexts } from "@kushi/core/lib/i18n/server-texts.ts";
import { type HtmlWriter, htmlWriter } from "./html.ts";

/** Every area the server has messages in: scripts/translations/server-areas.test.ts keeps it whole. */
const AREAS = ["auth-routes", "consent", "google", "integration-keys", "page-script", "pages"];

export type Interface = {
  readonly t: Translator;
  /** `t`, as HTML. */
  readonly html: HtmlWriter;
  /**
   * The language the app asked for, when it did and Kushi has it. The pages
   * pass it on in the address of each page they lead to, and keep nothing in
   * the browser: a page opened by itself is again in the browser's language.
   */
  readonly asked: Language | undefined;
  /** The text of each of `messages` as it is, for the script of a page to fill in. */
  readonly texts: <Name extends string>(
    messages: Readonly<Record<Name, { readonly area: string; readonly en: Text }>>,
  ) => Readonly<Record<string, Text>>;
};

const askedIn = (parameters: URLSearchParams): Language | undefined =>
  matchLanguage(languages, (parameters.get(LANGUAGE_PARAMETER) ?? "").split(" "));

export const interfaceOf = async (request: Request): Promise<Interface> => {
  const asked = askedIn(new URL(request.url).searchParams);
  const accepted = acceptedLanguages(request.headers.get("Accept-Language") ?? "");
  const loaded = await serverTexts(asked ?? chooseLanguage(accepted), AREAS);
  const t = createTranslator(() => loaded);
  return {
    t,
    html: htmlWriter(t),
    asked,
    texts: (messages) =>
      Object.fromEntries(
        Object.entries<{ readonly area: string; readonly en: Text }>(messages).map(
          ([name, { area, en }]) => [name, loaded.texts[area]?.[name] ?? en],
        ),
      ),
  };
};

/**
 * `path`, an address on this server, passing on the language the app asked
 * for. One it asked for in vain goes no further.
 */
export const inLanguage = (path: string, asked: Language | undefined): string => {
  const url = new URL(path, "https://this.server");
  if ((url.searchParams.get(LANGUAGE_PARAMETER) ?? undefined) === asked) return path;
  if (asked === undefined) url.searchParams.delete(LANGUAGE_PARAMETER);
  else url.searchParams.set(LANGUAGE_PARAMETER, asked);
  return `${url.pathname}${url.search}${url.hash}`;
};
