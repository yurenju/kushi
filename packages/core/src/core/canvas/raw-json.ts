/**
 * Editing JSON as text: where each part of it is written, and one part
 * written over with every other byte left as it was. Everything here takes
 * text known to be valid JSON, as `parseJson` took it, so nothing fails.
 */

/** Where something is written: from `from` up to `to`. */
type Span = { readonly from: number; readonly to: number };

/** A member of an object: its key, and where the key and the value are written. */
export type Member = { readonly key: string; readonly name: Span; readonly value: Span };

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;

const isSpace = (code: number): boolean =>
  code === 0x20 || code === 0x0a || code === 0x0d || code === 0x09;

const isOpening = (code: number): boolean => code === 0x7b || code === 0x5b;

const isClosing = (code: number): boolean => code === 0x7d || code === 0x5d;

/** The first place from `at` on that is not white space. */
const pastSpace = (text: string, at: number): number => {
  let next = at;
  while (isSpace(text.charCodeAt(next))) next += 1;
  return next;
};

/** Where the string opened by the quote at `at` ends, its closing quote included. */
const stringEnd = (text: string, at: number): number => {
  let end = at;
  for (;;) {
    end = text.indexOf('"', end + 1);
    let escapes = 0;
    while (text.charCodeAt(end - 1 - escapes) === BACKSLASH) escapes += 1;
    if (escapes % 2 === 0) return end + 1;
  }
};

/** Where the value starting at `at` ends. */
const valueEnd = (text: string, at: number): number => {
  const first = text.charCodeAt(at);
  if (first === QUOTE) return stringEnd(text, at);
  let end = at + 1;
  if (!isOpening(first)) {
    // A number, `true`, `false` or `null`.
    for (; end < text.length; end += 1) {
      const code = text.charCodeAt(end);
      if (code === COMMA || isSpace(code) || isClosing(code)) break;
    }
    return end;
  }
  let depth = 1;
  while (depth > 0) {
    const code = text.charCodeAt(end);
    if (code === QUOTE) {
      end = stringEnd(text, end);
      continue;
    }
    if (isOpening(code)) depth += 1;
    else if (isClosing(code)) depth -= 1;
    end += 1;
  }
  return end;
};

/** What the JSON `raw` holds. */
export const valueOf = (raw: string): unknown => JSON.parse(raw);

/** What the string `raw` says, which the many without an escape do as they are written. */
const stringOf = (raw: string): string =>
  raw.includes("\\") ? String(valueOf(raw)) : raw.slice(1, -1);

/** The members of the object opened by the `{` at `at`, in the order they are written. */
export const membersOf = (text: string, at = 0): readonly Member[] => {
  const members: Member[] = [];
  let next = pastSpace(text, at + 1);
  while (text.charCodeAt(next) === QUOTE) {
    const name = { from: next, to: stringEnd(text, next) };
    // Past the colon.
    const from = pastSpace(text, pastSpace(text, name.to) + 1);
    const value = { from, to: valueEnd(text, from) };
    members.push({ key: stringOf(text.slice(name.from, name.to)), name, value });
    next = pastSpace(text, value.to);
    if (text.charCodeAt(next) === COMMA) next = pastSpace(text, next + 1);
  }
  return members;
};

/** The elements of the array opened by the `[` at `at`, in order. */
export const elementsOf = (text: string, at = 0): readonly Span[] => {
  const elements: Span[] = [];
  let next = pastSpace(text, at + 1);
  while (!isClosing(text.charCodeAt(next))) {
    const to = valueEnd(text, next);
    elements.push({ from: next, to });
    next = pastSpace(text, to);
    if (text.charCodeAt(next) === COMMA) next = pastSpace(text, next + 1);
  }
  return elements;
};

/** What an object is written with around its members and between them. */
export type ObjectStyle = {
  /** Between `{` and the first key. */
  readonly open: string;
  /** Between a value and the next key, the comma included. */
  readonly between: string;
  /** Between a key and its value, the colon included. */
  readonly colon: string;
  /** Between the last value and `}`. */
  readonly close: string;
};

/** As `JSON.stringify` writes an object, which is how Obsidian writes what is on a canvas. */
const COMPACT: ObjectStyle = { open: "", between: ",", colon: ":", close: "" };

/** How the object `raw` is written, as `COMPACT` where it is empty. */
export const styleOf = (raw: string): ObjectStyle => {
  const members = membersOf(raw);
  const [first, second] = members;
  const last = members.at(-1);
  if (first === undefined || last === undefined) return COMPACT;
  const open = raw.slice(1, first.name.from);
  return {
    open,
    between: second === undefined ? `,${open}` : raw.slice(first.value.to, second.name.from),
    colon: raw.slice(first.name.to, first.value.from),
    close: raw.slice(last.value.to, raw.length - 1),
  };
};

/** An object with `members`, each a key and its value as JSON, written as `style`. */
export const writtenObject = (
  members: readonly (readonly [string, string])[],
  { open, between, colon, close }: ObjectStyle = COMPACT,
): string =>
  `{${open}${members.map(([key, value]) => JSON.stringify(key) + colon + value).join(between)}${close}}`;

/** `raw`, an object, without the member at `key`, however often it is there. */
const withoutMember = (raw: string, key: string): string => {
  const members = membersOf(raw);
  const at = members.findIndex((each) => each.key === key);
  const member = members[at];
  if (member === undefined) return raw;
  const before = members[at - 1];
  const after = members[at + 1];
  const [from, to] =
    before !== undefined
      ? [before.value.to, member.value.to]
      : [member.name.from, after?.name.from ?? member.value.to];
  return withoutMember(raw.slice(0, from) + raw.slice(to), key);
};

/**
 * `raw`, an object, with `value`, JSON, at `key`, or without that member
 * when it is undefined: written over where it is, a new one at the end the
 * way the others are. `members` are those of `raw`, when they are known.
 */
export const withMember = (
  raw: string,
  key: string,
  value: string | undefined,
  members: readonly Member[] = membersOf(raw),
): string => {
  if (value === undefined) return withoutMember(raw, key);
  const member = members.findLast((each) => each.key === key);
  if (member !== undefined) {
    return raw.slice(0, member.value.from) + value + raw.slice(member.value.to);
  }
  const last = members.at(-1);
  if (last === undefined) return writtenObject([[key, value]]);
  const { between, colon } = styleOf(raw);
  const end = last.value.to;
  return raw.slice(0, end) + between + JSON.stringify(key) + colon + value + raw.slice(end);
};

/** A part of a text to write over: from `from` up to `to`. */
export type TextEdit = Span & { readonly text: string };

/** `text` with `edits` made: in the order they come in it, none overlapping. */
export const withTextEdited = (text: string, edits: readonly TextEdit[]): string => {
  let past = 0;
  const parts = edits.map(({ from, to, text: instead }) => {
    const part = text.slice(past, from) + instead;
    past = to;
    return part;
  });
  return parts.join("") + text.slice(past);
};

/**
 * The string `raw` with `edits`, counted in what it says, made: in the order
 * they come in it, none overlapping. What is between them stays escaped as
 * it was.
 */
export const withStringEdited = (raw: string, edits: readonly TextEdit[]): string => {
  let at = 1;
  let index = 0;
  /** Where the character `wanted` of what it says is written. */
  const placeOf = (wanted: number): number => {
    for (; index < wanted; index += 1) {
      if (raw.charCodeAt(at) !== BACKSLASH) at += 1;
      else at += raw.charAt(at + 1) === "u" ? 6 : 2;
    }
    return at;
  };
  let edited = "";
  let past = 0;
  for (const { from, to, text } of edits) {
    edited += raw.slice(past, placeOf(from)) + JSON.stringify(text).slice(1, -1);
    past = placeOf(to);
  }
  return edited + raw.slice(past);
};

/** Whether two values JSON gave are the same, whatever the order of their members. */
export const isSameJson = (one: unknown, other: unknown): boolean => {
  if (one === other) return true;
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null) {
    return false;
  }
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  const others = new Map<string, unknown>(Object.entries(other));
  const entries = Object.entries(one);
  return (
    entries.length === others.size &&
    entries.every(([key, value]) => others.has(key) && isSameJson(value, others.get(key)))
  );
};
