import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** 重複的字詞: the words that come back in the note open, marked in its text and listed beside it (RepeatedWords in docs/design-system.md). */
export const repeatedWordsMessages = defineMessages("repeated-words", {
  panel: {
    about:
      "Read out: what the list beside the note is, of the words that are used more than once in it",
    en: "Repeated words",
  },
  within: {
    about:
      "Read out: what the two buttons “Nearby” and “Whole note” choose, which repeated words are marked",
    en: "Which repeats to mark",
  },
  near: {
    about:
      "Button, one of two, narrow: marks only the words used again within 100 characters. The other one is “Whole note”",
    en: "Nearby",
  },
  all: {
    about:
      "Button, one of two, narrow: marks every word used more than once, however far apart. The other one is “Nearby”",
    en: "Whole note",
  },
  atLeastLabel: {
    about: "Read out: what the choice of “At least 2 times” to “At least 5 times” is",
    en: "How often a word is used",
  },
  atLeast: {
    about:
      "One of the choices for which words are marked: those used {count} times or more in the note. {count} is 2 to 5",
    en: { one: "At least {count} time", other: "At least {count} times" },
  },
  foundNear: {
    about:
      "Small, over the list while “Nearby” is chosen: how many words it has, each used again within 100 characters. {count} is the number",
    en: {
      one: "{count} word, used again within 100 characters",
      other: "{count} words, used again within 100 characters",
    },
  },
  foundAll: {
    about:
      "Small, over the list while “Whole note” is chosen: how many words it has. {count} is the number",
    en: { one: "{count} word in the whole note", other: "{count} words in the whole note" },
  },
  nothing: {
    about: "In place of the list: no word of the note is used so often",
    en: "Nothing found",
  },
  times: {
    about:
      "Beside a word in the list: how many times the note has it. {count} is the number. Keep it short",
    en: { one: "{count} time", other: "{count} times" },
  },
  place: {
    about:
      "Under the note once one word is looked at: which of its places in the note this is. {word} is the word, {number} which place from the top, {total} how many there are",
    en: "{word} {number} / {total}",
  },
  previous: { about: "Button ↑, read out: goes to where the word is before this", en: "Previous" },
  next: { about: "Button ↓, read out: goes to where the word is after this", en: "Next" },
  showAll: {
    about: "Button ✕, read out: no longer looks at one word alone, and marks all of them again",
    en: "Back to all words",
  },
});
