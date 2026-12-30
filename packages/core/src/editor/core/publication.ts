/**
 * Publishing (發布) a note: the file it becomes, where that goes, and what
 * keeps it from being sent. The app shows this before it sends anything, and
 * the server, given the same, works it out again and sends that.
 */
import {
  type ArticleProperty,
  autoValue,
  fillIn,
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
import { type NoteText, parseNoteText, serializeNoteText } from "./note-text.ts";
import { readingOf } from "./preview.ts";
import {
  propertiesOf,
  type Property,
  type PropertyChange,
  settingProperty,
  textStart,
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
  /** In the title, which is sent as a property. */
  | { readonly _tag: "TitleImages"; readonly images: readonly string[] }
  /** Files named in ways Kushi does not turn into anything (`publishedText`). */
  | { readonly _tag: "Unconverted"; readonly files: readonly string[] }
  /** A `published` of the person's own, which publishing would write over. */
  | { readonly _tag: "OwnPublished" }
  /** The note's property, or with none named, all at its top, is written in a way Kushi does not read. */
  | { readonly _tag: "Unreadable"; readonly property?: string };

export type Publication = {
  readonly url: string;
  /** Where the file goes in the repo. */
  readonly to: string;
  /** All that is sent: the file's text, which is `properties` and `body`. */
  readonly text: string;
  readonly properties: readonly { readonly name: string; readonly values: readonly string[] }[];
  readonly body: string;
  /** The title, where one of the properties has it. */
  readonly title: string | undefined;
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

/** What the heading of level 1 on `line` of `note` says; undefined when that is none. */
const titleOn = (note: NoteText, line: number): string | undefined => {
  const text = note.lines[line]?.text;
  if (text === undefined || headingOn(text)?.level !== 1) return undefined;
  const description = describeNoteLine(note, line);
  return description.kind === "heading"
    ? readingOf(text, description, undefined).reading
    : undefined;
};

/** How one property is written, and asked for if it is; `values` undefined when it is left out. */
type Filled = {
  readonly asked?: Asked;
  readonly values?: readonly YamlValue[];
  readonly list?: boolean;
  /** Its value is the note's own, which stays as it is there. */
  readonly isOwn?: boolean;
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
  // A list in the note is one whatever the settings say.
  const list = property.list || own?.value?.list === true;
  // Several can only be the note's to say.
  if (values.length > 1) return { values, list, isOwn: true };
  const [mine] = values;
  if (property.from === "auto") {
    return mine === undefined
      ? { values: [autoValue(property.value, variables)], list }
      : { values: [mine], list, isOwn: true };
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
  return mine?.text === value
    ? { asked, values: [mine], list, isOwn: true }
    : { asked, values: [textValue(value)], list };
};

/** What publishing a note as `of` says comes to. */
export const publicationOf = (of: PublicationOf): Publication => {
  const { path, settings, day, name, answers } = of;
  const note = parseNote(withoutBom(of.text));
  const read = propertiesOf(note);
  const own = (property: string) => read?.find((each) => each.name === property);
  const properties = usableProperties(settings);
  const start = textStart(note);
  const heading = titleOn(note, start);
  // Typed on the publish screen, the title is that everywhere.
  const asksTitle = properties.find(
    (property) =>
      property.from === "typed" &&
      (property.name === "title" || property.value.trim() === "{title}"),
  );
  const typedTitle =
    asksTitle && (answers.get(asksTitle.name) ?? textIn(own(asksTitle.name))).trim();
  const title =
    typedTitle || textIn(own("title")) || heading || nfc(withoutNoteExtension(nameOf(path)));
  const variables = { date: day, name, title };
  const filled = properties.map((property) => ({
    property,
    ...fill(property, own(property.name), variables, answers.get(property.name)),
  }));
  const isTitle = ({ property, values, isOwn }: (typeof filled)[number]): boolean =>
    values !== undefined &&
    (property.name === "title" ||
      property === asksTitle ||
      (property.from !== "choice" &&
        property.value.includes("{title}") &&
        isOwn !== true &&
        !answers.has(property.name)));
  const titled = filled.find(({ property }) => property.name === "title" || property === asksTitle);
  const isTitleSent = filled.some(isTitle);
  const eol = note.lines[0]?.ending === "\r\n" ? "\r\n" : "\n";
  const sent = filled.flatMap(({ property, values, list = false }) =>
    values === undefined ? [] : [{ name: property.name, values, list }],
  );
  const written = sent.flatMap((each) => propertyLines(each.name, each.values, each.list));
  const body = publishedText(note, start, isTitleSent && heading !== undefined);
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
  else {
    for (const property of [PUBLISHED_TO, PUBLISHED]) {
      const there = own(property);
      if (there !== undefined && there.value === undefined) {
        obstacles.push({ _tag: "Unreadable", property });
      }
    }
    const values = own(PUBLISHED)?.value?.values ?? [];
    if (values.some((value) => !isWebAddress(value.text))) obstacles.push({ _tag: "OwnPublished" });
  }
  if (!isArticleName(name) || (isSetUp(settings) && !isArticlePath(to))) {
    obstacles.push({ _tag: "BadName" });
  }
  if (read === undefined) obstacles.push({ _tag: "Unreadable" });
  for (const { obstacle } of filled) if (obstacle !== undefined) obstacles.push(obstacle);
  if (body.images.length > 0) obstacles.push({ _tag: "Images", images: body.images });
  if (body.titleImages.length > 0) {
    obstacles.push({ _tag: "TitleImages", images: body.titleImages });
  }
  if (body.unconverted.length > 0) {
    obstacles.push({ _tag: "Unconverted", files: body.unconverted });
  }
  const change = (property: string, values: readonly YamlValue[], list = false) =>
    settingProperty(note, property, { values, list });
  return {
    url,
    to,
    text,
    properties: sent.map((each) => ({
      name: each.name,
      values: each.values.map((value) => value.text),
    })),
    body: bodyText,
    title: isTitleSent ? (titled?.values?.[0]?.text ?? title) : undefined,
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
      ...filled.flatMap(({ property, values, list, isOwn }) =>
        values === undefined || isOwn === true ? [] : [change(property.name, values, list)],
      ),
      change(PUBLISHED, [textValue(url)]),
      change(PUBLISHED_TO, [textValue(to)]),
    ],
  };
};
