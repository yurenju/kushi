// What on the page is in another language than the interface's, for the tests
// that go through the screens in English and in Japanese.
import { translationFiles } from "virtual:kushi-translations";
import { isTexts, type Language, type Texts } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { t } from "../lib/i18n/index.ts";

const loadTexts = async (language: Language): Promise<Texts> => {
  const file = translationFiles[language];
  if (file === null) return {};
  const texts: unknown = await (await fetch(file)).json();
  return isTexts(texts) ? texts : panic(`no translations in ${file}`);
};

const formsOf = (texts: Texts): readonly string[] =>
  Object.values(texts)
    .flatMap((area) => Object.values(area ?? {}))
    .flatMap((text) => (typeof text === "string" ? [text] : Object.values(text)));

/** What reads as `form` with anything for its variables; its tags put nothing on screen. */
const patternOf = (form: string): RegExp => {
  const literal = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
  const pieces = form.replaceAll(/<\/?\w+>/gu, "").split(/\{\w+\}/u);
  return new RegExp(`^${pieces.map(literal).join(".+")}$`, "u");
};

const HAN = /\p{Script=Han}/u;
const NOT_ENGLISH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。、；：（）「」]/u;
/** Characters the Chinese interface is full of, which Japanese writes another way or not at all. */
const ONLY_CHINESE =
  /[這個們沒還檔裡讀寫關與為從對說擇刪會應當發實經續斷單雙專區參變嗎把也很吧讓邊錄號圖據處總歸兩戶檢剛]/u;

/** The texts of the Chinese interface that `language` writes otherwise, as patterns. */
const chineseTexts = async (language: Language): Promise<readonly RegExp[]> => {
  const [chinese, own] = await Promise.all([loadTexts("zh-Hant"), loadTexts(language)]);
  const known = new Set(formsOf(own));
  return formsOf(chinese)
    .filter((form) => HAN.test(form.replaceAll(/\{\w+\}|<\/?\w+>/gu, "")) && !known.has(form))
    .map(patternOf);
};

const ATTRIBUTES = [
  "aria-label",
  "aria-description",
  "title",
  "placeholder",
  "abbr",
  "alt",
  "data-hint",
  "data-text",
  "data-offer",
];

/** Everything the elements `within` selects say, to the eye, on hover, and to a screen reader. */
const saidWithin = (within: string): readonly string[] => {
  const roots = document.querySelectorAll(within);
  if (roots.length === 0) return panic(`nothing on the page is ${within}`);
  return [...roots]
    .flatMap((root) => [root, ...root.querySelectorAll("*")])
    .flatMap((element) => [
      ...ATTRIBUTES.flatMap((name) => element.getAttribute(name) ?? []),
      ...[...element.childNodes].flatMap((node) => (node instanceof Text ? [node.data] : [])),
      // What a sentence with elements in it says is in pieces above.
      ...(element.children.length > 0 && element.children.length < 4 ? [element.textContent] : []),
    ])
    .map((text) => text.trim())
    .filter((text) => text !== "");
};

/**
 * The texts on the page, or in the elements `within` selects, that are not
 * in the interface's language: known by the letters they are in, and by
 * being what the Chinese interface says, as Japanese has the letters too.
 * What the test's vault holds has to be in the interface's language as well.
 */
export const otherLanguageIn = async (within = "body"): Promise<readonly string[]> => {
  const language = t.language();
  const letters = language === "en" ? NOT_ENGLISH : ONLY_CHINESE;
  const chinese = await chineseTexts(language);
  return [
    ...new Set(
      saidWithin(within).filter(
        (text) => letters.test(text) || chinese.some((pattern) => pattern.test(text)),
      ),
    ),
  ];
};
