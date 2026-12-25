// What of the page is still in another language than the interface's, for the
// tests that go through the screens in English and in Japanese.
import { translationFiles } from "virtual:kushi-translations";
import { isTexts, type Language, type Texts } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";

const loadTexts = async (language: Language): Promise<Texts> => {
  const texts: unknown = await (await fetch(translationFiles[language] ?? "")).json();
  return isTexts(texts) ? texts : panic(`no translations in ${language}`);
};

const formsOf = (texts: Texts): string[] =>
  Object.values(texts)
    .flatMap((area) => Object.values(area ?? {}))
    .flatMap((text) => (typeof text === "string" ? [text] : Object.values(text)));

const CHINESE = /[\u3400-\u9fff]/u;

/** What reads as `form` with anything for its variables; its tags put nothing on screen. */
const patternOf = (form: string): RegExp => {
  const literal = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
  const pieces = form.replaceAll(/<\/?\w+>/gu, "").split(/\{\w+\}/u);
  return new RegExp(`^${pieces.map(literal).join(".+")}$`, "u");
};

/** Everything the page says, to the eye and to a screen reader. */
const saidOnPage = (): string[] => {
  const said: (string | null)[] = [];
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Element)) {
      said.push(node.nodeValue);
      continue;
    }
    for (const name of ["aria-label", "title", "placeholder", "alt", "aria-description"]) {
      said.push(node.getAttribute(name));
    }
    // What a sentence with elements in it says is in pieces above.
    if (node.children.length > 0 && node.children.length < 4) said.push(node.textContent);
  }
  return said.map((text) => text?.trim() ?? "").filter((text) => text !== "");
};

/**
 * What the page says in the Chinese interface's words while the interface
 * is in `language`: in a test, whose files have names of their own, that is
 * a text nobody translated. Words the two languages write alike do not count.
 */
export const chineseShown = async (language: Language): Promise<string[]> => {
  const chinese = formsOf(await loadTexts("zh-Hant")).filter((form) =>
    CHINESE.test(form.replaceAll(/\{\w+\}|<\/?\w+>/gu, "")),
  );
  const own = new Set(
    translationFiles[language] === null ? [] : formsOf(await loadTexts(language)),
  );
  const patterns = chinese.filter((form) => !own.has(form)).map(patternOf);
  return [
    ...new Set(saidOnPage().filter((text) => patterns.some((pattern) => pattern.test(text)))),
  ];
};
