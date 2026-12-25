// What of the interface is in another language than it should be, for the tests of a screen in English and Japanese.
import { panic } from "@kushi/core/lib/result/index.ts";
import { t } from "../lib/i18n/index.ts";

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

/** What the editor has wherever one is, for its own tests. */
const OF_THE_EDITOR = ".kushi-link-suggestions, .kushi-link-preview";

/** Every text in the elements `within` selects, those only read out or shown on hover too. */
const textsWithin = (within: string): readonly string[] => {
  const roots = document.querySelectorAll(within);
  if (roots.length === 0) return panic(`nothing on the page is ${within}`);
  return [...roots]
    .flatMap((root) => [root, ...root.querySelectorAll("*")])
    .filter((element) => element.closest(OF_THE_EDITOR) === null)
    .flatMap((element) => [
      ...ATTRIBUTES.flatMap((name) => element.getAttribute(name) ?? []),
      ...[...element.childNodes].flatMap((node) =>
        node instanceof Text && node.data.trim() !== "" ? [node.data] : [],
      ),
    ]);
};

/** Characters the Chinese interface is full of, which Japanese writes another way or not at all. */
const ONLY_CHINESE =
  /[這個們沒還檔裡讀寫關與為從對說擇刪會應當發實經續斷單雙專區參變的嗎把也很吧讓邊錄號圖據處總歸兩戶檢剛]/u;
const NOT_ENGLISH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。、；：（）「」]/u;

/**
 * The texts in the elements `within` selects that are not in the interface's
 * language. What the vault of the test holds has to be in that language too.
 */
export const otherLanguageIn = (within: string): readonly string[] => {
  const other = t.language() === "en" ? NOT_ENGLISH : ONLY_CHINESE;
  return [...new Set(textsWithin(within).filter((text) => other.test(text)))];
};
