/**
 * The properties (屬性) at the top of a note, as far as publishing (發布)
 * needs them: read by name, and some of them set, every other byte of the
 * note staying as it was.
 */
import {
  propertyLines,
  PUBLISHED_TO,
  readYaml,
  type YamlValue,
} from "../../core/publishing/index.ts";
import { scanBlocks } from "./blocks.ts";
import { BOM, withoutBom } from "./link-sources.ts";
import { type Line, type NoteText, parseNoteText, serializeNoteText } from "./note-text.ts";

/** A property's values: several, or one in a list, only when `list`. */
export type PropertyValue = { readonly values: readonly YamlValue[]; readonly list: boolean };

export type Property = {
  readonly name: string;
  /** Undefined for what Kushi does not read: a mapping, a block of text, an anchor. */
  readonly value: PropertyValue | undefined;
  /** Its lines, from `from` up to `to`, not included. */
  readonly from: number;
  readonly to: number;
};

const KEY = /^((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#"'[\]{},&*!|>%@`][^#]*?))\s*:(?:\s(.*))?$/;

/** An item of a list in brackets, and the `,` or `]` after it: quotes are quotes only where it starts. */
const ITEM = /\s*("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s,[\]{}"'][^,[\]{}]*?)\s*([,\]])/y;

/** The values of `[a, "b"]`; undefined for a list Kushi does not read all of. */
const bracketed = (yaml: string): readonly YamlValue[] | undefined => {
  if (!yaml.startsWith("[")) return undefined;
  const values: YamlValue[] = [];
  let at = 1;
  for (;;) {
    // Nothing more, after a `,` too.
    const end = /^\s*\]\s*(?:\s#.*)?$/.test(yaml.slice(at));
    if (end) return values;
    ITEM.lastIndex = at;
    const [, item = "", after] = ITEM.exec(yaml) ?? [];
    const value = readYaml(item);
    // Read only in part, it has a comment in it, which goes on over what is after.
    if (item === "" || value?.yaml !== item) return undefined;
    values.push(value);
    at = after === "]" ? ITEM.lastIndex - 1 : ITEM.lastIndex;
  }
};

/** The value written after a property's name, and on the lines under it. */
const valueOf = (after: string, under: readonly string[]): PropertyValue | undefined => {
  const lines = under.filter((line) => !/^\s*(?:#|$)/.test(line));
  const first = readYaml(after);
  if (lines.length > 0) {
    if (first?.yaml !== "") return undefined;
    const items = lines.map((line) => /^(\s*)-(?:\s(.*))?$/.exec(line));
    const values = items.flatMap((item) =>
      // Further in, it goes on with the item before.
      item === null || item[1] !== items[0]?.[1] ? [] : (readYaml(item[2] ?? "") ?? []),
    );
    return values.length === lines.length ? { values, list: true } : undefined;
  }
  if (first !== undefined) return { values: first.yaml === "" ? [] : [first], list: false };
  const values = bracketed(after.trim());
  return values && { values, list: true };
};

/** The line that closes the frontmatter of `note`; undefined when it has none. */
const closingLine = (note: NoteText): number | undefined => {
  const at = scanBlocks(note).findIndex(
    (block) => block?.block === "frontmatter" && block.part === "close",
  );
  return at === -1 ? undefined : at;
};

/** The properties of `note`, in order; undefined when what is at its top is not a list of them. */
export const propertiesOf = (note: NoteText): readonly Property[] | undefined => {
  const close = closingLine(note) ?? 0;
  const properties: Property[] = [];
  const texts = note.lines.map((line) => line.text);
  for (let from = 1; from < close;) {
    const text = texts[from] ?? "";
    if (/^\s*(?:#|$)/.test(text)) {
      from += 1;
      continue;
    }
    const [, key = "", after = ""] = KEY.exec(text) ?? [];
    const name = readYaml(key)?.text ?? "";
    if (name === "" || properties.some((property) => property.name === name)) return undefined;
    let to = from + 1;
    // Under it: indented, or a list's item, which need not be; and what is between them.
    for (
      let next = to;
      next < close && /^(?:\s|-(?:\s|$)|#|$)/.test(texts[next] ?? "");
      next += 1
    ) {
      if (/^(?:\s+[^\s#]|-)/.test(texts[next] ?? "")) to = next + 1;
    }
    properties.push({ name, value: valueOf(after, texts.slice(from + 1, to)), from, to });
    from = to;
  }
  return properties;
};

/** The first line of `note` with text in it after its frontmatter; the number of its lines when there is none. */
export const textStart = (note: NoteText): number => {
  const from = (closingLine(note) ?? -1) + 1;
  const first = note.lines.findIndex((line, index) => index >= from && line.text.trim() !== "");
  return first === -1 ? note.lines.length : first;
};

/** A property to set, or with no `lines` to take out; `was` is its lines before that, joined, undefined when there were none. */
export type PropertyChange = {
  readonly name: string;
  readonly was?: string | undefined;
  readonly lines: readonly string[];
  /** What it says, where Kushi fills it in without asking (自動帶入): to know it again. */
  readonly filledIn?: string;
};

/** The lines of `property` in `note`, joined. */
const sourceOf = (note: NoteText, property: Property | undefined): string | undefined =>
  property &&
  note.lines
    .slice(property.from, property.to)
    .map((line) => line.text)
    .join("\n");

/** What sets the property `name` of `note` to `value`. */
export const settingProperty = (
  note: NoteText,
  name: string,
  value: PropertyValue,
): PropertyChange => ({
  name,
  was: sourceOf(
    note,
    propertiesOf(note)?.find((property) => property.name === name),
  ),
  lines: propertyLines(name, value.values, value.list),
});

/** What takes the property `name` out of `note`. */
export const removingProperty = (note: NoteText, name: string): PropertyChange => ({
  ...settingProperty(note, name, { values: [], list: false }),
  lines: [],
});

/**
 * `text`, a note's, with `changes` made to its properties: only those that
 * are still as they were, as what was written in one since is kept. A new one
 * goes after the others, below `---` lines made for it when there are none;
 * and those go once nothing is between them any more, with the blank line
 * that was made below them, unless what is under it would become properties.
 */
export const withProperties = (text: string, changes: readonly PropertyChange[]): string => {
  const bom = text.startsWith(BOM) ? BOM : "";
  let note = parseNoteText(withoutBom(text));
  const ending = note.lines[0]?.ending === "\r\n" ? "\r\n" : "\n";
  const asLines = (lines: readonly string[]): Line[] =>
    lines.map((line) => ({ text: line, ending }));
  for (const { name, was, lines } of changes) {
    const there = propertiesOf(note)?.find((property) => property.name === name);
    if (sourceOf(note, there) !== was || (there === undefined && lines.length === 0)) continue;
    const close = closingLine(note);
    if (close === undefined) {
      const isBlank = (note.lines[0]?.text ?? "").trim() === "";
      const after = isBlank ? note.lines : [...asLines([""]), ...note.lines];
      note = { lines: [...asLines(["---", ...lines, "---"]), ...after] };
      continue;
    }
    const { from, to } = there ?? { from: close, to: close };
    note = { lines: note.lines.toSpliced(from, to - from, ...asLines(lines)) };
    if (lines.length === 0 && closingLine(note) === 1) {
      const [first, ...rest] = note.lines.slice(2);
      const opens = (line: Line | undefined) => line?.text.startsWith("---") === true;
      const isBlank = first?.text === "" && rest.length > 0;
      note = opens(first)
        ? { lines: note.lines.toSpliced(0, 2, ...asLines([""])) }
        : { lines: note.lines.slice(isBlank && !opens(rest[0]) ? 3 : 2) };
    }
  }
  return bom + serializeNoteText(note);
};

/** `text` without its properties: every byte after them. */
const restOf = (text: string): string => {
  const note = parseNoteText(withoutBom(text));
  return serializeNoteText({ lines: note.lines.slice((closingLine(note) ?? -1) + 1) });
};

/** Whether two texts are the same below their properties, but for the blank line made there with them. */
const isSameBelow = (one: string, other: string): boolean => {
  const [a, b] = [restOf(one), restOf(other)];
  return a.endsWith(b) || b.endsWith(a);
};

/**
 * What `changer` makes of the properties of `base`, made in `other`, which
 * has changes of its own; undefined when `changer` changed more, or the two
 * changed the same one.
 */
const withChangesOf = (changer: string, other: string, base: string): string | undefined => {
  const [from, to, onto] = [base, changer, other].map((text) => parseNoteText(withoutBom(text)));
  if (from === undefined || to === undefined || onto === undefined) return undefined;
  const [before, after, there] = [from, to, onto].map(propertiesOf);
  if (before === undefined || after === undefined || there === undefined) return undefined;
  const inBase = (name: string) =>
    sourceOf(
      from,
      before.find((each) => each.name === name),
    );
  const inOther = (name: string) =>
    sourceOf(
      onto,
      there.find((each) => each.name === name),
    );
  const takenOut = before
    .filter(({ name }) => !after.some((each) => each.name === name))
    .map(({ name }): PropertyChange => ({ name, was: inBase(name), lines: [] }));
  const changes = after.flatMap((property): PropertyChange[] => {
    const { name } = property;
    const lines = to.lines.slice(property.from, property.to).map((line) => line.text);
    const [was, now] = [inBase(name), lines.join("\n")];
    return now === was || now === inOther(name) ? [] : [{ name, was, lines }];
  });
  changes.push(...takenOut.filter(({ name }) => inOther(name) !== undefined));
  if (changes.some(({ name, was }) => inOther(name) !== was)) return undefined;
  // It changed nothing but these: made in the base, they come to its text.
  const all = after.flatMap((property): PropertyChange[] => {
    const lines = to.lines.slice(property.from, property.to).map((line) => line.text);
    return [{ name: property.name, was: inBase(property.name), lines }];
  });
  return withProperties(base, [...all, ...takenOut]) === changer
    ? withProperties(other, changes)
    : undefined;
};

/**
 * Merges a note changed in two places since it was `base`, where one of them
 * only set properties, as publishing (發布) does: undefined when neither
 * did, both set the same one, or neither has been published, as any other
 * note is merged as ever.
 */
export const mergeByProperties = (theirs: string, ours: string, base: string): string | undefined =>
  // Most changes are to what is below: those are told without reading any property.
  (theirs + ours).includes(PUBLISHED_TO) && (isSameBelow(theirs, base) || isSameBelow(ours, base))
    ? (withChangesOf(theirs, ours, base) ?? withChangesOf(ours, theirs, base))
    : undefined;
