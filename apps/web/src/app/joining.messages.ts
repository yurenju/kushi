import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Putting whole sentences, or names, one after another (joining.ts). For parts of a sentence there is no such thing: they are one message. */
export const joiningMessages = defineMessages("joining", {
  sentence: {
    about:
      "A sentence after another: {before} and {next} are each whole, with their own full stop. Only the space between is to translate",
    en: "{before} {next}",
  },
  name: {
    about:
      "A file’s or folder’s name after others in a list: {before} are the ones before, {next} the next",
    en: "{before}, {next}",
  },
});
