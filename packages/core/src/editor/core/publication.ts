/**
 * Publishing (發布) a note: the file it becomes, where that goes, and what
 * keeps it from being sent. The app shows this before it sends anything, and
 * the server, given the same, works it out again and sends that.
 */
import {
  type ArticleProperty,
  fillIn,
  fixedValue,
  hasVariables,
  isArticleName,
  isArticlePath,
  isSetUp,
  isWebAddress,
  propertyLines,
  PUBLISHED,
  PUBLISHED_TO,
  type PublishingSettings,
  textValue,
  usableProperties,
  type Variables,
  type YamlValue,
} from "../../core/publishing/index.ts";
import type { Day } from "../../core/tasks/index.ts";
import { nameOf, nfc, type NotePath, withoutNoteExtension } from "../../core/vault/index.ts";
import { sha256Hex } from "../../lib/sha256/index.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import { headingOn } from "./append.ts";
import { withoutBom } from "./link-sources.ts";
import { describeNoteLine } from "./note-context.ts";
import { type Line, type NoteText, parseNoteText, serializeNoteText } from "./note-text.ts";
import { readingOf } from "./preview.ts";
import {
  linesAfterProperties,
  propertiesOf,
  type Property,
  type PropertyChange,
  settingProperty,
} from "./properties.ts";
import { publishedText } from "./published-text.ts";
import { parseNote } from "./task-lines.ts";

/** Where a published note is: its address, when it has one that may be opened, and its file in the repo. */
export type PublishedAt = { readonly url: string | undefined; readonly to: string };

const textIn = (property: Property | undefined): string => property?.value?.values[0]?.text ?? "";

/** Where the note `text` was published; undefined when it was not. */
export const publishedAt = (text: string): PublishedAt | undefined => {
  // Asked with every key typed in a note.
  if (!text.includes(PUBLISHED_TO)) return undefined;
  const properties = propertiesOf(parseNoteText(withoutBom(text)));
  const said = (name: string) => textIn(properties?.find((each) => each.name === name));
  const [url, to] = [said(PUBLISHED), said(PUBLISHED_TO)];
  return to === "" ? undefined : { url: isWebAddress(url) ? url : undefined, to };
};

/** What publishing a note goes by: the note, the settings, and what was chosen on the publish screen (發布畫面). */
export type PublicationOf = {
  readonly path: NotePath;
  readonly text: string;
  readonly settings: PublishingSettings;
  /** The day it is published for the first time, where the person is. */
  readonly day: Day;
  /** Its English name (英文名稱). */
  readonly name: string;
  /** What was typed or chosen for a property, by its name; what was not touched is left out. */
  readonly answers: ReadonlyMap<string, string>;
};

/** A property to ask for on the publish screen. */
export type Asked = {
  readonly name: string;
  readonly value: string;
  /** What to choose from; undefined for one to type. */
  readonly options?: readonly string[];
  readonly optional: boolean;
};

/** What keeps a note from being sent. */
export type Obstacle =
  | { readonly _tag: "NotSetUp" }
  | { readonly _tag: "AlreadyPublished" }
  | { readonly _tag: "BadName" }
  | { readonly _tag: "Empty"; readonly property: string }
  | { readonly _tag: "Images"; readonly images: readonly string[] }
  /** The note's property, or with none named, all at its top, is written in a way Kushi does not read. */
  | { readonly _tag: "Unreadable"; readonly property?: string };

export type Publication = {
  readonly url: string;
  /** Where the file goes in the repo. */
  readonly to: string;
  /** All that is sent: the file's text. */
  readonly text: string;
  readonly asked: readonly Asked[];
  /** The names of the note's properties that are not sent. */
  readonly notSent: readonly string[];
  /** What the links and embeds that become plain text say. */
  readonly links: readonly string[];
  readonly embeds: readonly string[];
  readonly obstacles: readonly Obstacle[];
  /** Tells this file, going there, from every other. */
  readonly hash: string;
  /** What the note gets once it is published. */
  readonly changes: readonly PropertyChange[];
};

/** What the note says at its start: the heading of level 1 its text opens with, as it reads, and the lines after it. */
const withoutTitle = (
  lines: readonly Line[],
): { readonly heading: string; readonly rest: readonly Line[] } => {
  const note: NoteText = { lines: lines.length === 0 ? [{ text: "", ending: "" }] : lines };
  const description = describeNoteLine(note, 0);
  const text = note.lines[0]?.text ?? "";
  if (description.kind !== "heading" || headingOn(text)?.level !== 1) {
    return { heading: "", rest: lines };
  }
  const rest = lines.slice(1);
  const first = rest.findIndex((line) => line.text.trim() !== "");
  return {
    heading: readingOf(text, description, undefined).reading,
    rest: first === -1 ? [] : rest.slice(first),
  };
};

/** How one property is written, and asked for if it is; `values` undefined when it is left out. */
type Filled = {
  readonly asked?: Asked;
  readonly values?: readonly YamlValue[];
  readonly obstacle?: Obstacle;
};

/** What `property` comes to: `own`, what the note says of it, goes before what the settings do. */
const fill = (
  property: ArticleProperty,
  own: Property | undefined,
  variables: Variables,
  answer: string | undefined,
): Filled => {
  const { name } = property;
  if (own !== undefined && own.value === undefined) {
    return { obstacle: { _tag: "Unreadable", property: name } };
  }
  const values = own?.value?.values ?? [];
  // Several can only be the note's to say, and are a list whatever the settings say.
  if (values.length > 1) return { values };
  const [mine] = values;
  if (property.from === "auto") {
    if (mine !== undefined) return { values: [mine] };
    const { value } = property;
    const text = fillIn(value, variables);
    // A day and a year are no text to a site: it sorts by them.
    const isYaml = !hasVariables(value) || value === "{date}" || value === "{year}";
    return { values: [isYaml ? fixedValue(text) : textValue(text)] };
  }
  const start = property.from === "typed" ? fillIn(property.value, variables) : property.options[0];
  const value = answer ?? mine?.text ?? start ?? "";
  const optional = property.from === "typed" && property.optional;
  const asked: Asked = {
    name,
    value,
    optional,
    ...(property.from === "choice"
      ? { options: [...new Set([...(mine === undefined ? [] : [mine.text]), ...property.options])] }
      : {}),
  };
  if (value.trim() === "") {
    return optional ? { asked } : { asked, obstacle: { _tag: "Empty", property: name } };
  }
  // As the note has it, it keeps how it is written there: a date that is one stays one.
  return { asked, values: [mine?.text === value ? mine : textValue(value)] };
};

/** What publishing a note as `of` says comes to. */
export const publicationOf = (of: PublicationOf): Publication => {
  const { path, settings, day, name, answers } = of;
  const note = parseNote(withoutBom(of.text));
  const read = propertiesOf(note);
  const own = (property: string) => read?.find((each) => each.name === property);
  const { heading, rest } = withoutTitle(linesAfterProperties(note));
  const title = textIn(own("title")) || heading || nfc(withoutNoteExtension(nameOf(path)));
  const variables = { date: day, name, title };
  const properties = usableProperties(settings);
  const filled = properties.map((property) => ({
    property,
    ...fill(property, own(property.name), variables, answers.get(property.name)),
  }));
  const eol = note.lines[0]?.ending === "\r\n" ? "\r\n" : "\n";
  const written = filled.flatMap(({ property, values }) =>
    values === undefined
      ? []
      : propertyLines(property.name, values, property.list || values.length > 1),
  );
  // A task's ID (`Line.taskLink`) is Kushi's own.
  const body = publishedText({ lines: rest.map(({ text, ending }) => ({ text, ending })) });
  const bodyText = serializeNoteText(body.note);
  // Without properties of its own, a line `---` at the top would open some.
  const top =
    written.length > 0 ? ["---", ...written, "---", ""] : /^---/.test(bodyText) ? [""] : [];
  const text = top.map((line) => line + eol).join("") + bodyText;
  const to = fillIn(settings.path, variables);
  const url = fillIn(settings.url, variables);
  const obstacles: Obstacle[] = [];
  if (!isSetUp(settings)) obstacles.push({ _tag: "NotSetUp" });
  if (textIn(own(PUBLISHED_TO)) !== "") obstacles.push({ _tag: "AlreadyPublished" });
  if (!isArticleName(name) || (isSetUp(settings) && !isArticlePath(to))) {
    obstacles.push({ _tag: "BadName" });
  }
  if (read === undefined) obstacles.push({ _tag: "Unreadable" });
  for (const { obstacle } of filled) if (obstacle !== undefined) obstacles.push(obstacle);
  if (body.images.length > 0) obstacles.push({ _tag: "Images", images: body.images });
  const change = (property: string, values: readonly YamlValue[], list: boolean) =>
    settingProperty(note, property, { values, list }) ?? [];
  return {
    url,
    to,
    text,
    asked: filled.flatMap(({ asked }) => asked ?? []),
    notSent: (read ?? [])
      .map((property) => property.name)
      .filter((each) => each !== PUBLISHED && each !== PUBLISHED_TO)
      .filter((each) => !properties.some((property) => property.name === each)),
    links: body.links,
    embeds: body.embeds,
    obstacles,
    hash: sha256Hex(
      encodeUtf8(JSON.stringify([settings.repo.toLowerCase(), settings.branch, to, url, text])),
    ),
    changes: [
      ...filled.flatMap(({ property, values }) =>
        values === undefined
          ? []
          : change(property.name, values, property.list || values.length > 1),
      ),
      change(PUBLISHED, [textValue(url)], false),
      change(PUBLISHED_TO, [textValue(to)], false),
    ].flat(),
  };
};
