/**
 * Publishing (發布) a note: the file it becomes, where that goes, and what
 * keeps it from being sent. The app shows this before it sends anything, and
 * the server, given the same, works it out again and sends that.
 */
import {
  type ArticleProperty,
  assetNames,
  autoValue,
  fillIn,
  inDestination,
  isArticleName,
  isArticlePath,
  isSetUp,
  isWebAddress,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  MAX_IMAGES_BYTES,
  propertyLines,
  PUBLISHED,
  PUBLISHED_TO,
  type PublishingSettings,
  textValue,
  usableProperties,
  type Variables,
  type YamlValue,
} from "../../core/publishing/index.ts";
import {
  type LinkedFiles,
  resolveLink,
  resolveMarkdownDestination,
} from "../../core/links/index.ts";
import type { Day } from "../../core/tasks/index.ts";
import {
  isImagePath,
  nameOf,
  nfc,
  type NotePath,
  withoutNoteExtension,
} from "../../core/vault/index.ts";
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
import { type PlaceImage, publishedText } from "./published-text.ts";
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

/** An image's content, as far as publishing looks at it: its SHA-256, and how many bytes it is. */
export type ImageContent = { readonly hash: string; readonly size: number };

/** An image (圖片) sent with an article. */
export type ArticleImage = {
  /** Its file in the vault. */
  readonly path: NotePath;
  /** Where it goes in the repo: in `assets`, beside the article. */
  readonly to: string;
  /** Undefined while it is not read. */
  readonly content: ImageContent | undefined;
};

/** What publishing a note goes by: the note, the settings, the vault's images, and what was chosen on the publish screen (發布畫面). */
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
  /** The vault's files, which its images are found in; undefined while they are not listed. */
  readonly files: LinkedFiles | undefined;
  /** What the image at a path has in it; undefined while it is not read. `images` tells which to read. */
  readonly content: (image: NotePath) => ImageContent | undefined;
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
  /** No file of the vault is there. */
  | { readonly _tag: "MissingImages"; readonly images: readonly string[] }
  /** Nobody knows yet what is in them. */
  | { readonly _tag: "UnreadImages"; readonly images: readonly string[] }
  /** Each is over `limit`, in bytes. */
  | { readonly _tag: "LargeImages"; readonly images: readonly string[]; readonly limit: number }
  /** All together are over `limit`, in bytes. */
  | { readonly _tag: "ImagesTogether"; readonly size: number; readonly limit: number }
  | { readonly _tag: "TooManyImages"; readonly count: number; readonly limit: number }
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
  /** The article's file as it is sent, which is `properties` and `body`. */
  readonly text: string;
  readonly properties: readonly { readonly name: string; readonly values: readonly string[] }[];
  readonly body: string;
  /** The images sent with it, in the order they come. */
  readonly images: readonly ArticleImage[];
  /** The title, where one of the properties has it. */
  readonly title: string | undefined;
  readonly asked: readonly Asked[];
  /** The names of the note's properties that are not sent. */
  readonly notSent: readonly string[];
  /** What the links and embeds that become plain text say. */
  readonly links: readonly string[];
  readonly embeds: readonly string[];
  readonly obstacles: readonly Obstacle[];
  /** Tells this file and its images, going there, from every other. */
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

/** Where each image of the note goes in the folder of the article at `to`, as the text comes to them. */
const imagesOf = ({ path, files, content }: PublicationOf, to: string) => {
  const folder = to.slice(0, to.lastIndexOf("/") + 1);
  const nameFor = assetNames();
  const images = new Map<NotePath, ArticleImage>();
  const place: PlaceImage = ({ syntax, target }) => {
    if (files === undefined) return undefined;
    const image = (syntax === "wiki" ? resolveLink : resolveMarkdownDestination)(
      files,
      path,
      target,
    );
    // `![[a.png]]` is `a.png.md` where there is one, as in the editor, which shows no image then.
    if (image === undefined || !isImagePath(image)) return undefined;
    const known = images.get(image);
    const at = known?.to ?? `${folder}assets/${nameFor(nameOf(image))}`;
    if (known === undefined) images.set(image, { path: image, to: at, content: content(image) });
    return `./assets/${inDestination(nameOf(at))}`;
  };
  return { images, place };
};

/** What keeps `images` from being sent. */
const imageObstacles = (images: readonly ArticleImage[]): readonly Obstacle[] => {
  const obstacles: Obstacle[] = [];
  const named = (which: readonly ArticleImage[]) => which.map(({ path }) => nameOf(path));
  const unread = images.filter(({ content }) => content === undefined);
  if (unread.length > 0) obstacles.push({ _tag: "UnreadImages", images: named(unread) });
  const large = images.filter(({ content }) => (content?.size ?? 0) > MAX_IMAGE_BYTES);
  if (large.length > 0) {
    obstacles.push({ _tag: "LargeImages", images: named(large), limit: MAX_IMAGE_BYTES });
  }
  const size = images.reduce((sum, { content }) => sum + (content?.size ?? 0), 0);
  // Said of them all only where it is not one of them alone.
  if (large.length === 0 && size > MAX_IMAGES_BYTES) {
    obstacles.push({ _tag: "ImagesTogether", size, limit: MAX_IMAGES_BYTES });
  }
  if (images.length > MAX_IMAGES) {
    obstacles.push({ _tag: "TooManyImages", count: images.length, limit: MAX_IMAGES });
  }
  return obstacles;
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
  const to = fillIn(settings.path, variables);
  const { images: placed, place } = imagesOf(of, to);
  const body = publishedText(note, start, isTitleSent && heading !== undefined, place);
  const images = [...placed.values()];
  const bodyText = serializeNoteText(body.note);
  // Without properties of its own, a line `---` at the top would open some.
  const top =
    written.length > 0 ? ["---", ...written, "---", ""] : /^---/.test(bodyText) ? [""] : [];
  const text = top.map((line) => line + eol).join("") + bodyText;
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
  if (body.unplaced.length > 0) {
    const _tag = of.files === undefined ? "UnreadImages" : "MissingImages";
    obstacles.push({ _tag, images: body.unplaced });
  }
  obstacles.push(...imageObstacles(images));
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
    images,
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
      encodeUtf8(
        JSON.stringify([
          settings.repo.toLowerCase(),
          settings.branch,
          to,
          url,
          text,
          ...images.map((image) => [image.to, image.content?.hash]),
        ]),
      ),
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
