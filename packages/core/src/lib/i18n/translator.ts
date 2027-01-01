// Not from its index: Node, where the check of the translations reads the
// messages, cannot run the classes there as they are written.
import { panic } from "../result/defect.ts";
import { isRecord } from "../record/index.ts";
import { type Language, SOURCE_LANGUAGE } from "./language.ts";
import { isText, type Message, TAG, type Text, VARIABLE } from "./message.ts";

/** The translations of a language, by the area and the name of each message. */
export type Texts = { readonly [area: string]: { readonly [name: string]: Text } | undefined };

/** Whether `value`, from a file, is the translations of a language. */
export const isTexts = (value: unknown): value is Texts =>
  isRecord(value) &&
  Object.values(value).every((area) => isRecord(area) && Object.values(area).every(isText));

/**
 * The texts in a translation file, by name, without the English each is from.
 * What is wrong with a file is for the check to say; here that text is left out.
 */
export const textsIn = (file: unknown): { readonly [name: string]: Text } =>
  Object.fromEntries(
    Object.entries(isRecord(file) ? file : {}).flatMap(([name, message]) =>
      isRecord(message) && isText(message["text"]) ? [[name, message["text"]] as const] : [],
    ),
  );

/** The language something is written in, with its translations; English needs none. */
export type Loaded = { readonly language: Language; readonly texts: Texts };

/** `count` is the number that chooses the plural form. Numbers are written as the language does. */
export type Values<Variables extends string> = {
  readonly [Name in Variables]: Name extends "count" ? number : string | number;
};

/** What `t` is to be given besides the message: nothing for one with no variables. */
type Given<Variables extends string> = [Variables] extends [never]
  ? []
  : [values: Values<Variables>];

/** An element around part of a text, from what is in it. */
export type Wrap<Node> = (children: Node) => Node;

/** Makes one of the pieces of a text: plain text, and elements. */
export type Join<Node> = (pieces: readonly (string | Node)[]) => Node;

/** What a message with elements in it is to be given: a variable may be an element itself. */
export type NodeValues<Variables extends string, Tags extends string, Node> = {
  readonly [Name in Variables]: Name extends "count" ? number : string | number | Node;
} & { readonly [Name in Tags]: Wrap<Node> };

/** Writes messages, numbers and dates in one language. */
export type Translator = {
  /** The text of `message`, for one without elements (`<link>…</link>`). */
  <Variables extends string = never>(
    message: Message<Variables>,
    ...values: Given<Variables>
  ): string;
  readonly language: () => Language;
  /** `message` with elements in it, its pieces put together by `join`: into React nodes, or HTML. */
  readonly compose: <Node, Variables extends string = never, Tags extends string = never>(
    join: Join<Node>,
    message: Message<Variables, Tags>,
    values: NodeValues<Variables, Tags, Node>,
  ) => Node;
  readonly number: (value: number, options?: Intl.NumberFormatOptions) => string;
  readonly date: (value: Date, options: Intl.DateTimeFormatOptions) => string;
  /** The items as one text: "a, b, and c". */
  readonly list: (items: readonly string[], options?: Intl.ListFormatOptions) => string;
  /** Compares names, to sort them as the language does. */
  readonly collator: (options?: Intl.CollatorOptions) => Intl.Collator;
};

/** Keeps each formatter: making one takes far longer than using it. */
const kept = <Options, Formatter>(make: (language: Language, options?: Options) => Formatter) => {
  const made = new Map<string, Formatter>();
  return (language: Language, options?: Options): Formatter => {
    const key = `${language} ${JSON.stringify(options)}`;
    const formatter = made.get(key) ?? make(language, options);
    made.set(key, formatter);
    return formatter;
  };
};

const numbers = kept(
  (language, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(language, options),
);
const dates = kept(
  (language, options?: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language, options),
);
const lists = kept(
  (language, options?: Intl.ListFormatOptions) => new Intl.ListFormat(language, options),
);
/** The list as text, with the space Chinese has between its own words (和) and a number or a Latin letter, which Intl leaves out. */
const spaced = (parts: readonly { readonly value: string }[]): string =>
  parts
    .map(({ value }) => value)
    .reduce(
      (text, part) =>
        /\p{Script=Han}$/u.test(text) && /^[\p{Script=Latin}\p{N}]/u.test(part)
          ? `${text} ${part}`
          : text + part,
      "",
    );
const collators = kept(
  (language, options?: Intl.CollatorOptions) => new Intl.Collator(language, options),
);
const plurals = kept((language) => new Intl.PluralRules(language));

type AnyValues<Node> = { readonly [name: string]: string | number | Node | Wrap<Node> };

/** `message` in the language of `loaded`, or in English when it has no translation, in the form `count` takes. */
const contentOf = (
  { language, texts }: Loaded,
  message: Message<string, string>,
  count: unknown,
): { readonly language: Language; readonly content: string } => {
  const translated = texts[message.area]?.[message.name];
  const spoken = translated === undefined ? SOURCE_LANGUAGE : language;
  const text = translated ?? message.en;
  if (typeof text === "string") return { language: spoken, content: text };
  if (typeof count !== "number") return panic("a plural message was given no count");
  return { language: spoken, content: text[plurals(spoken).select(count)] ?? text.other };
};

const isWrap = <Node>(value: string | number | Node | Wrap<Node>): value is Wrap<Node> =>
  typeof value === "function";

/** `content` with its variables and elements filled in; what is filled in is not read again. */
const fill = <Node>(
  content: string,
  language: Language,
  values: AnyValues<Node>,
  join: Join<Node>,
): Node => {
  const pieces: (string | Node)[] = [];
  const addText = (text: string) => {
    let end = 0;
    for (const { 0: whole, 1: name = "", index } of text.matchAll(VARIABLE)) {
      if (index > end) pieces.push(text.slice(end, index));
      end = index + whole.length;
      const value = values[name] ?? whole;
      if (isWrap(value)) pieces.push(whole);
      else pieces.push(typeof value === "number" ? numbers(language).format(value) : value);
    }
    if (end < text.length) pieces.push(text.slice(end));
  };
  let end = 0;
  for (const { 0: whole, 1: name = "", 2: inside = "", index } of content.matchAll(TAG)) {
    addText(content.slice(end, index));
    end = index + whole.length;
    const wrap = values[name];
    const children = fill(inside, language, values, join);
    if (wrap !== undefined && isWrap(wrap)) pieces.push(wrap(children));
    else pieces.push(children);
  }
  addText(content.slice(end));
  return join(pieces);
};

/**
 * Writes in the language `loaded` gives each time something is written. The
 * server makes one for each request; the app has a single one (`t` in
 * apps/web/src/lib/i18n/).
 */
export const createTranslator = (loaded: () => Loaded): Translator => {
  const compose = <Node>(
    join: Join<Node>,
    message: Message<string, string>,
    values: AnyValues<Node>,
  ) => {
    const { language, content } = contentOf(loaded(), message, values["count"]);
    return fill(content, language, values, join);
  };
  const write = (message: Message<string>, values: AnyValues<string> = {}): string =>
    compose<string>((pieces) => pieces.join(""), message, values);
  const language = () => loaded().language;
  return Object.assign(write, {
    language,
    compose,
    number: (value: number, options?: Intl.NumberFormatOptions) =>
      numbers(language(), options).format(value),
    date: (value: Date, options: Intl.DateTimeFormatOptions) =>
      dates(language(), options).format(value),
    list: (items: readonly string[], options?: Intl.ListFormatOptions) =>
      spaced(lists(language(), options).formatToParts(items)),
    collator: (options?: Intl.CollatorOptions) => collators(language(), options),
  });
};
