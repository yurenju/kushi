/**
 * The properties (屬性) at the top of a note, as far as publishing (發布)
 * needs them: read by name, and some of them set, every other byte of the
 * note staying as it was.
 */
import { propertyLines, readYaml, type YamlValue } from "../../core/publishing/index.ts";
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

/** The value written after a property's name, and on the lines under it. */
const valueOf = (after: string, under: readonly string[]): PropertyValue | undefined => {
  const lines = under.filter((line) => !/^\s*(?:#|$)/.test(line));
  const first = readYaml(after);
  if (lines.length > 0) {
    if (first?.yaml !== "") return undefined;
    const items = lines.map((line) => /^\s*-(?:\s(.*))?$/.exec(line));
    const values = items.flatMap((item) => (item === null ? [] : (readYaml(item[1] ?? "") ?? [])));
    return values.length === lines.length ? { values, list: true } : undefined;
  }
  if (first !== undefined) return { values: first.yaml === "" ? [] : [first], list: false };
  const inside = /^\[(.*)\]\s*(?:\s#.*)?$/.exec(after.trim())?.[1];
  if (inside === undefined) return undefined;
  const parts = inside.match(/(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'])+/g) ?? [];
  const values = parts
    .filter((part) => part.trim() !== "")
    .flatMap((part) => (/^[^"']*[[\]{}]/.test(part.trim()) ? [] : (readYaml(part) ?? [])));
  const count = parts.filter((part) => part.trim() !== "").length;
  return values.length === count ? { values, list: true } : undefined;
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

/** The lines of `note` after its frontmatter, but for the blank ones they start with. */
export const linesAfterProperties = (note: NoteText): readonly Line[] => {
  const body = note.lines.slice((closingLine(note) ?? -1) + 1);
  const first = body.findIndex((line) => line.text.trim() !== "");
  return first === -1 ? [] : body.slice(first);
};

/** A property to set, `was` being its lines before that, joined; undefined when there were none. */
export type PropertyChange = {
  readonly name: string;
  readonly was?: string | undefined;
  readonly lines: readonly string[];
};

/** The lines of `property` in `note`, joined. */
const sourceOf = (note: NoteText, property: Property | undefined): string | undefined =>
  property &&
  note.lines
    .slice(property.from, property.to)
    .map((line) => line.text)
    .join("\n");

const isSameValue = (one: PropertyValue, other: PropertyValue): boolean =>
  one.list === other.list &&
  one.values.length === other.values.length &&
  one.values.every(({ yaml }, index) => yaml === other.values[index]?.yaml);

/** What sets the property `name` of `note` to `value`; undefined when it is that already. */
export const settingProperty = (
  note: NoteText,
  name: string,
  value: PropertyValue,
): PropertyChange | undefined => {
  const there = propertiesOf(note)?.find((property) => property.name === name);
  if (there?.value !== undefined && isSameValue(there.value, value)) return undefined;
  const lines = propertyLines(name, value.values, value.list);
  return { name, was: sourceOf(note, there), lines };
};

/**
 * `text`, a note's, with `changes` made to its properties: only those that
 * are still as they were, as what was written in one since is kept. A new one
 * goes after the others, below `---` lines made for it when there are none.
 */
export const withProperties = (text: string, changes: readonly PropertyChange[]): string => {
  const bom = text.startsWith(BOM) ? BOM : "";
  let note = parseNoteText(withoutBom(text));
  const ending = note.lines[0]?.ending === "\r\n" ? "\r\n" : "\n";
  const asLines = (lines: readonly string[]): Line[] =>
    lines.map((line) => ({ text: line, ending }));
  for (const { name, was, lines } of changes) {
    const there = propertiesOf(note)?.find((property) => property.name === name);
    if (sourceOf(note, there) !== was) continue;
    const close = closingLine(note);
    if (close === undefined) {
      const isBlank = (note.lines[0]?.text ?? "").trim() === "";
      const after = isBlank ? note.lines : [...asLines([""]), ...note.lines];
      note = { lines: [...asLines(["---", ...lines, "---"]), ...after] };
      continue;
    }
    const { from, to } = there ?? { from: close, to: close };
    note = { lines: note.lines.toSpliced(from, to - from, ...asLines(lines)) };
  }
  return bom + serializeNoteText(note);
};

/** `text` without its properties: every byte after them. */
const restOf = (text: string): string => {
  const note = parseNoteText(withoutBom(text));
  return serializeNoteText({ lines: note.lines.slice((closingLine(note) ?? -1) + 1) });
};

/**
 * What `changer` makes of the properties of `base`, made in `other`, which
 * has changes of its own; undefined when `changer` changed more, took one
 * out, or the two changed the same one.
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
  if (before.some(({ name }) => !after.some((each) => each.name === name))) return undefined;
  const changes = after.flatMap((property): PropertyChange[] => {
    const { name } = property;
    const lines = to.lines.slice(property.from, property.to).map((line) => line.text);
    const [was, now] = [inBase(name), lines.join("\n")];
    return now === was || now === inOther(name) ? [] : [{ name, was, lines }];
  });
  if (changes.some(({ name, was }) => inOther(name) !== was)) return undefined;
  // It changed nothing but these: made in the base, they come to its text.
  const all = after.flatMap((property): PropertyChange[] => {
    const lines = to.lines.slice(property.from, property.to).map((line) => line.text);
    return [{ name: property.name, was: inBase(property.name), lines }];
  });
  return withProperties(base, all) === changer ? withProperties(other, changes) : undefined;
};

/**
 * Merges a note changed in two places since it was `base`, where one of them
 * only set properties, as publishing (發布) does: undefined when neither
 * did, or both set the same one.
 */
export const mergeByProperties = (theirs: string, ours: string, base: string): string | undefined =>
  // Most changes are to what is below: those are told without reading any property.
  restOf(theirs).endsWith(restOf(base)) || restOf(ours).endsWith(restOf(base))
    ? (withChangesOf(theirs, ours, base) ?? withChangesOf(ours, theirs, base))
    : undefined;
