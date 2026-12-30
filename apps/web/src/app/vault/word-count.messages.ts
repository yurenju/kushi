import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** How long the note open is, or what is selected of it (word-count.tsx). A Chinese or Japanese character counts as a word. */
export const wordCountMessages = defineMessages("word-count", {
  words: {
    about:
      "How many words the note has: faint in the window’s bottom right corner, and on top of the note’s menu. {count} is the number. In Chinese and Japanese each character counts as a word",
    en: { one: "{count} word", other: "{count} words" },
  },
  wordsSelected: {
    about:
      "In place of “{count} words” while text is selected: how many words that has. {count} is the number",
    en: { one: "{count} word selected", other: "{count} words selected" },
  },
  characters: {
    about:
      "On top of the note’s menu, after how many words the note, or the text selected, has: how many characters, with punctuation and without spaces. {count} is the number",
    en: { one: "{count} character", other: "{count} characters" },
  },
  both: {
    about:
      "On top of the note’s menu: {words} is “139 words” or “39 words selected”, {characters} is “182 characters”. Only what is between them is to translate",
    en: "{words} · {characters}",
  },
});
