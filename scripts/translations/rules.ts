// The rules the interface's messages and their translations keep
// (docs/agents/coding-standards.md, 介面文字). scripts/translations/check.ts
// reads the files and prints what these say.
import {
  isText,
  LANGUAGES,
  SOURCE_LANGUAGE,
  TAG,
  type Text,
  VARIABLE,
} from "../../packages/core/src/lib/i18n/index.ts";
import { COPY_MARK } from "../../packages/core/src/core/saving/copy-mark.ts";
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { CHINESE_OR_JAPANESE } from "../../lint/kushi-plugin.ts";
import { type App, TRANSLATIONS } from "./files.ts";

/** A message as the code has it. */
export type Defined = { readonly about: string; readonly en: Text };

/** The messages of one `<area>.messages.ts`. */
export type Area = {
  readonly area: string;
  readonly app: App;
  /** From the repo's root. */
  readonly file: string;
  readonly messages: ReadonlyMap<string, Defined>;
};

export type Sources = {
  readonly areas: readonly Area[];
  /** Every file in the folder of translations, by its path from there. */
  readonly files: ReadonlyMap<string, string>;
  /** Each language's name, by its code. */
  readonly languages?: Readonly<Record<string, string>>;
};

/** The variables and the elements in `content`, as they are written, each once. */
const placeholdersIn = (content: string): readonly string[] => [
  ...new Set([
    ...Array.from(content.matchAll(VARIABLE), ([whole]) => whole),
    ...Array.from(content.matchAll(TAG), ([, name]) => `<${name}>`),
  ]),
];

/** What is left of `content` once its variables and elements are out: no brace, no bracket. */
const isMalformed = (content: string): boolean => {
  let rest = content.replace(VARIABLE, "");
  for (let last = ""; last !== rest;) {
    last = rest;
    rest = rest.replace(TAG, "$2");
  }
  return /[{}<>]/.test(rest);
};

const formsOf = (text: Text): Readonly<Record<string, string>> =>
  typeof text === "string" ? { text } : { ...text };

const sameText = (a: unknown, b: Text): boolean => {
  if (typeof a === "string" || typeof b === "string") return a === b;
  if (!isRecord(a)) return false;
  const forms = Object.entries(b);
  return Object.keys(a).length === forms.length && forms.every(([form, text]) => a[form] === text);
};

const quoted = (names: readonly string[]): string => names.join(", ");

/** What is wrong with the placeholders and plural forms of `text`, against those English has. */
const textProblems = (text: Text, english: Text, language: string): readonly string[] => {
  if (typeof text === "string" && typeof english !== "string") {
    return [
      `English has plural forms, this is one text. Write an object with the forms ${language} has: ${quoted(pluralFormsOf(language))}.`,
    ];
  }
  if (typeof text !== "string" && typeof english === "string") {
    return ["English is one text, this has plural forms. Write it as one text."];
  }
  const problems: string[] = [];
  if (typeof text !== "string") {
    const needed = pluralFormsOf(language);
    const missing = needed.filter((form) => !Object.hasOwn(text, form));
    const extra = Object.keys(text).filter((form) => !needed.includes(form));
    if (missing.length > 0) {
      problems.push(
        `The plural form ${quoted(missing)} is missing. ${language} has: ${quoted(needed)}.`,
      );
    }
    if (extra.length > 0) {
      problems.push(
        `${language} has no plural form ${quoted(extra)}. Remove it; it has: ${quoted(needed)}.`,
      );
    }
  }
  const expected = placeholdersIn(typeof english === "string" ? english : english.other);
  for (const [form, content] of Object.entries(formsOf(text))) {
    const at = typeof text === "string" ? "" : ` in "${form}"`;
    if (content.trim() === "") problems.push(`The text${at} is empty. Write it.`);
    else if (isMalformed(content)) {
      problems.push(
        `A brace or an angle bracket${at} belongs to no variable or element. Write a variable as {name}, an element as <name>…</name>, and pass any other such text in a variable.`,
      );
    }
    const found = placeholdersIn(content);
    // "One change" says as much as "{count} change".
    const mayLack = typeof text !== "string" && form !== "other" ? ["{count}"] : [];
    const missing = expected.filter((each) => !found.includes(each) && !mayLack.includes(each));
    const unknown = found.filter((each) => !expected.includes(each));
    if (missing.length > 0) {
      problems.push(`${quoted(missing)} is missing${at}. Put it where the sentence needs it.`);
    }
    if (unknown.length > 0) {
      problems.push(`English has no ${quoted(unknown)}${at}. Use the names English has.`);
    }
  }
  return problems;
};

const pluralFormsOf = (language: string): readonly string[] =>
  new Intl.PluralRules(language).resolvedOptions().pluralCategories;

const sourceProblems = ({ area, file, messages }: Area): readonly string[] =>
  [...messages].flatMap(([name, { about, en }]) => {
    const problems: string[] = [];
    if (about.trim() === "") {
      problems.push(
        "`about` is empty. Say in English where the text is shown, what it is (button, heading, status, aria-label…) and what each variable is: who translates it sees nothing else.",
      );
    } else {
      const untold = placeholdersIn(formsOf(en)["other"] ?? formsOf(en)["text"] ?? "")
        .filter((each) => each.startsWith("{") && each !== "{count}")
        .filter((each) => !about.includes(each));
      if (untold.length > 0) {
        problems.push(`\`about\` does not say what ${quoted(untold)} is. Add it, braces included.`);
      }
    }
    if (typeof en !== "string" && !en.other.includes("{count}")) {
      problems.push(
        "A message with plural forms has to say {count} in `other`: it is the number that chooses the form.",
      );
    }
    problems.push(...textProblems(en, en, SOURCE_LANGUAGE), ...fileNameProblems(area, name, en));
    return problems.map((problem) => `${file}: "${name}": ${problem}`);
  });

/** The area whose messages are names of files (apps/web/src/app/vault/file-names.messages.ts). */
const FILE_NAMES = "file-names";
/** In it, what a conflict copy has after the name of its note. */
const CONFLICT_MARK = "conflictMark";
/** What Windows, macOS, or a link to the note may not take in a name. */
// oxlint-disable-next-line no-control-regex -- these are among them.
const NOT_IN_FILE_NAMES = /[/\\:*?"<>|#^[\]\u0000-\u001f\u007f]/;

/** What keeps the text `name` of `FILE_NAMES` from being a file's name; nothing for any other area. */
const fileNameProblems = (area: string, name: string, text: Text): readonly string[] => {
  if (area !== FILE_NAMES) return [];
  const contents = Object.values(formsOf(text));
  const isMark = contents.some((content) => content.includes("{when}"));
  if (
    contents.some((content) => {
      const rest = content.replace(VARIABLE, "");
      return (
        NOT_IN_FILE_NAMES.test(rest) || /^\.|[. ]$/.test(rest) || (!isMark && rest.startsWith(" "))
      );
    })
  ) {
    return [
      'a file cannot be called this on every system. Leave out / \\ : * ? " < > | # ^ [ ], a dot at the start, a dot or a space at the end, and a space at the start of a whole name.',
    ];
  }
  const isKnown = contents.every((content) =>
    ["12-25 10.30", "12-25 10.30 2"].every((when) =>
      COPY_MARK.test(content.replace("{when}", when)),
    ),
  );
  return name !== CONFLICT_MARK || isKnown
    ? []
    : [
        "every device knows a conflict copy by the form of its name, which this has not. Write （Kushi <one word> {when}）, or the same in half-width brackets with a space before them, no other bracket in it.",
      ];
};

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** What is wrong with the file at `path` (from the folder of translations), the one `language` keeps for `area`. */
const translationProblems = (
  { area, app, file, messages }: Area,
  {
    language,
    languageName,
    files,
  }: {
    readonly language: string;
    readonly languageName: string;
    readonly files: ReadonlyMap<string, string>;
  },
): readonly string[] => {
  const path = `${language}/${app}/${area}.json`;
  const at = `${TRANSLATIONS}/${path}`;
  const guide = `Read ${TRANSLATIONS}/${language}/guide.md first.`;
  const content = files.get(path);
  if (content === undefined) {
    return [
      `${at}: the ${languageName} translation of ${file} is missing. ${guide} Then make the file, with every message of the area: { "<name>": { "from": <the English>, "text": <the translation> } }.`,
    ];
  }
  const translations = parsed(content);
  if (!isRecord(translations)) {
    return [`${at}: this is not a JSON object. Fix it, or write it again from ${file}.`];
  }
  const problems: string[] = [];
  const add = (name: string, problem: string) =>
    problems.push(`${at}: "${name}" (${languageName}): ${problem}`);

  for (const [name, { about, en }] of messages) {
    const translation = translations[name];
    if (translation === undefined) {
      add(
        name,
        `not translated. ${guide} Then add it: "${name}": { "from": ${JSON.stringify(en)}, "text": … }. What it is: ${about}`,
      );
      continue;
    }
    if (!isRecord(translation) || !isText(translation["text"])) {
      add(name, 'this has to be { "from": <the English>, "text": <the translation> }.');
      continue;
    }
    const { from, text } = translation;
    if (!sameText(from, en)) {
      add(
        name,
        `the English has changed since this was translated.\n    from: ${JSON.stringify(from)}\n    now:  ${JSON.stringify(en)}\n  ${guide} Then look at "text" again, change it where needed, and set "from" to the English of now.`,
      );
    }
    for (const problem of [
      ...textProblems(text, en, language),
      ...fileNameProblems(area, name, text),
    ]) {
      add(name, problem);
    }
  }
  for (const name of Object.keys(translations)) {
    if (!messages.has(name)) {
      add(name, `${file} has no such message. Remove it here, or rename it with the message.`);
    }
  }
  return problems;
};

/** Everything that breaks a rule, each with where it is and what to do; empty when nothing does. */
export const findProblems = ({
  areas,
  files,
  languages = LANGUAGES,
}: Sources): readonly string[] => {
  const translated = Object.keys(languages).filter((language) => language !== SOURCE_LANGUAGE);
  const problems: string[] = [];

  const seen = new Map<string, string>();
  for (const { area, file } of areas) {
    const other = seen.get(area);
    if (other !== undefined) {
      problems.push(
        `${file}: ${other} already has the area "${area}". Give one of them another name.`,
      );
    }
    seen.set(area, file);
  }

  problems.push(...areas.flatMap(sourceProblems));

  const expected = new Set<string>();
  for (const [language, languageName] of Object.entries(languages)) {
    const guide = `${language}/guide.md`;
    expected.add(guide);
    if (!files.has(guide)) {
      problems.push(
        `${TRANSLATIONS}/${guide}: the guide to writing ${languageName} is missing. Write it as the other languages have it: the words for Kushi's terms, and the tone.`,
      );
    }
  }
  for (const language of translated) {
    for (const area of areas) {
      expected.add(`${language}/${area.app}/${area.area}.json`);
      problems.push(
        ...translationProblems(area, { language, languageName: languages[language] ?? "", files }),
      );
    }
  }
  for (const path of files.keys()) {
    if (expected.has(path)) continue;
    problems.push(
      `${TRANSLATIONS}/${path}: no area or language has this file. Remove it, or rename it as its <area>.messages.ts (apps/<app>/src/) or its language (packages/core/src/lib/i18n/language.ts) is called.`,
    );
  }
  return problems;
};

/**
 * What is in Chinese or Japanese in a page as it is written, `file`: seen by
 * everyone until the app runs. The rest of the code is checked by lint
 * (kushi/no-untranslated-text).
 */
export const pageProblems = (file: string, html: string): readonly string[] => {
  const code = html.replaceAll(/<!--[\s\S]*?-->/g, (comment) => comment.replaceAll(/[^\n]/g, " "));
  return code
    .split("\n")
    .flatMap((line, index) =>
      CHINESE_OR_JAPANESE.test(line)
        ? [
            `${file}:${index + 1}: Chinese or Japanese in the page is shown so in every language. Write it in English, or have the app write it from a message in <area>.messages.ts.`,
          ]
        : [],
    );
};
