import { isRecord } from "../record/index.ts";

/** What a message says in one language: one text or, where a number changes the words, one for each plural form. */
export type Text = string | PluralForms;

/** The forms `Intl.PluralRules` tells apart in a language; every one has at least `other`. */
export type PluralForms = {
  readonly [Form in Exclude<Intl.LDMLPluralRule, "other">]?: string;
} & { readonly other: string };

/** Whether `value`, from a file, is a text or plural forms, all of them texts. */
export const isText = (value: unknown): value is Text =>
  typeof value === "string" ||
  (isRecord(value) &&
    typeof value["other"] === "string" &&
    Object.values(value).every((form) => typeof form === "string"));

/** English as it is written in the code. */
type EnglishText = string | { readonly one: string; readonly other: string };

/** The names in braces in `Content`: "a {b} c {d}" has "b" | "d". */
type VariablesIn<Content extends string> = Content extends `${string}{${infer Name}}${infer Rest}`
  ? Name | VariablesIn<Rest>
  : never;

/** The names of the elements in `Content`: "see <link>the page</link>" has "link". */
type TagsIn<Content extends string> = Content extends `${string}</${infer Name}>${infer Rest}`
  ? Name | TagsIn<Rest>
  : never;

type VariablesOf<English extends EnglishText> = English extends PluralForms
  ? VariablesIn<English["other"]> | "count"
  : English extends string
    ? VariablesIn<English>
    : never;

type TagsOf<English extends EnglishText> = English extends PluralForms
  ? TagsIn<English["other"]>
  : English extends string
    ? TagsIn<English>
    : never;

/**
 * One message of the interface, with the names of what it is to be given:
 * `Message` takes nothing, so it can be kept in a constant or a prop and
 * written with `t(message)` where it is shown.
 */
export type Message<Variables extends string = never, Tags extends string = never> = {
  readonly area: string;
  readonly name: string;
  readonly en: Text;
  /** Where it is shown and what it is, for who translates it. Not in a production build. */
  readonly about?: string;
  /** Never there: they only have the type carry the names. */
  readonly variables?: Variables;
  readonly tags?: Tags;
};

type Definitions = {
  readonly [name: string]: { readonly about: string; readonly en: EnglishText };
};

type Messages<Defined extends Definitions> = {
  readonly [Name in keyof Defined]: Message<
    VariablesOf<Defined[Name]["en"]>,
    TagsOf<Defined[Name]["en"]>
  >;
};

/**
 * The messages of one area (docs/agents/coding-standards.md, 介面文字), in a
 * file of their own called `<area>.messages.ts`, beside the code that shows them.
 */
export const defineMessages = <const Defined extends Definitions>(
  area: string,
  definitions: Defined,
): Messages<Defined> =>
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- the same names, each with its own `en`, whose variables and tags the type reads from it
  Object.fromEntries(
    Object.entries(definitions).map(([name, definition]) => [name, { ...definition, area, name }]),
  ) as Messages<Defined>;

/** `{name}` in a text. */
export const VARIABLE = /\{([a-zA-Z][a-zA-Z0-9]*)\}/g;

/** `<name>…</name>` in a text. */
export const TAG = /<([a-zA-Z][a-zA-Z0-9]*)>(.*?)<\/\1>/gs;
