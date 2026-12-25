// The texts of the script in the server's pages. The script is one for every
// language: it has `texts`, those of the page's own language, and `write` to
// fill them in, as `t` does.
import { integrationKeysMessages } from "./integration-keys.messages.ts";
import type { Interface } from "./language.ts";
import { pageScriptMessages } from "./page-script.messages.ts";

const { separator, allVaults, wholeVaults, appendOnly, read, append, write, never, expires } =
  integrationKeysMessages;
/** What the script says of a new key as the list says it of the others. */
const KEY_MESSAGES = {
  separator,
  allVaults,
  wholeVaults,
  appendOnly,
  read,
  append,
  write,
  never,
  expires,
};

/** The script's expression that writes a message, given `values`, an object as the script has it. */
export const written = (name: keyof typeof pageScriptMessages, values = "{}"): string =>
  `write(texts.${name}, ${values})`;

/** `written`, for what the list of keys says as well. */
export const writtenOfKeys = (name: keyof typeof KEY_MESSAGES, values = "{}"): string =>
  `write(keyTexts.${name}, ${values})`;

/** `value` as the script can have it: nothing in it ends the script. */
const literal = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

/** What comes before the script. */
export const scriptTexts = ({ t, texts }: Interface): string => `
const language = ${literal(t.language())};
const texts = ${literal(texts(pageScriptMessages))};
const keyTexts = ${literal(texts(KEY_MESSAGES))};
const plural = new Intl.PluralRules(language);
const write = (text, values) =>
  (typeof text === "string" ? text : (text[plural.select(values.count)] ?? text.other)).replace(
    /{(\\w+)}/g,
    (whole, name) => {
      const value = values[name] ?? whole;
      return typeof value === "number" ? value.toLocaleString(language) : value;
    },
  );
`;
