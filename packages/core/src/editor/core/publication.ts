/**
 * Publishing (發布) a note: the file it becomes, where that goes, and what
 * keeps it from being sent. The app shows this before it sends anything, and
 * the server, given the same, works it out again and sends that.
 */
import {
  type ArticleProperty,
  assetNames,
  autoValue,
  dayIn,
  fillIn,
  inDestination,
  isArticleName,
  isArticlePath,
  isSetUp,
  isUpdatedAt,
  isWebAddress,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  MAX_IMAGES_BYTES,
  nameIn,
  propertyLines,
  PUBLISHED,
  PUBLISHED_TO,
  type PublishedFile,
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
import { type Day, isDay } from "../../core/tasks/index.ts";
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
  removingProperty,
  settingProperty,
  textStart,
} from "./properties.ts";
import { type PlaceImage, type PublishedText, publishedText } from "./published-text.ts";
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

/** What Kushi's server knows of an article (文章) that is published, besides what its note says. */
export type PublishedArticle = {
  /** What was last sent of it; left out when that is not known, as for one in another repo. */
  readonly files?: readonly PublishedFile[] | undefined;
  /** When it was published for the first time, and as what; left out while not known. */
  readonly day?: Day;
  readonly name?: string;
};

/** What publishing a note goes by: the note, the settings, the vault's images, and what was chosen on the publish screen (發布畫面). */
export type PublicationOf = {
  readonly path: NotePath;
  readonly text: string;
  readonly settings: PublishingSettings;
  /**
   * Updates (更新) this article: it is where the note says, with the day and
   * the name it got then, not `day` and `name`. Left out, the note is published for the first time.
   */
  readonly article?: PublishedArticle | undefined;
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
  /** The note says it is published where no article is (`isUpdatedAt`). */
  | { readonly _tag: "BadPlace"; readonly place: string }
  /** The property is new, and goes by the day or the name the article got, which is not known. */
  | { readonly _tag: "UnknownValue"; readonly property: string }
  /** A `published` of the person's own, which publishing would write over. */
  | { readonly _tag: "OwnPublished" }
  /** The note's property, or with none named, all at its top, is written in a way Kushi does not read. */
  | { readonly _tag: "Unreadable"; readonly property?: string };

/** The note's heading at its top, which is not sent, while the `title` that is, in `property`, is another. */
export type OtherTitle = {
  readonly heading: string;
  readonly title: string;
  readonly property: string;
};

export type Publication = {
  readonly url: string;
  /** Where the file goes in the repo. */
  readonly to: string;
  /** Its English name; undefined for an article whose name is not known any more. */
  readonly name: string | undefined;
  /** The article's file as it is sent, which is `properties` and `body`. */
  readonly text: string;
  readonly properties: readonly { readonly name: string; readonly values: readonly string[] }[];
  readonly body: string;
  /** The images sent with it, in the order they come. */
  readonly images: readonly ArticleImage[];
  /** The title, where one of the properties has it. */
  readonly title: string | undefined;
  /** Undefined when the title sent is what the note's heading says, or the note has none. */
  readonly otherTitle: OtherTitle | undefined;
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

/** What there is to fill in of an article: `title` always, the others unless they are not known any more. */
type Known = { readonly title: string } & {
  readonly [Name in "date" | "name"]: Variables[Name] | undefined;
};

/** `rule` filled in by `known`; undefined when it goes by what is not. */
const fillWith = (rule: string, { title, date, name }: Known): Variables | undefined =>
  (date === undefined && /\{(?:date|year)\}/.test(rule)) ||
  (name === undefined && rule.includes("{name}"))
    ? undefined
    : { title, date: date ?? "", name: name ?? "" };

/**
 * What `property` comes to: `own`, what the note says of it, goes before what
 * the settings do. In an update, one that may be left out is, where the note
 * has none: it was then.
 */
const fill = (
  property: ArticleProperty,
  own: Property | undefined,
  known: Known,
  answer: string | undefined,
  isUpdate: boolean,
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
  const variables = property.from === "choice" ? undefined : fillWith(property.value, known);
  if (property.from === "auto") {
    if (mine !== undefined) return { values: [mine], list, isOwn: true };
    return variables === undefined
      ? { obstacle: { _tag: "UnknownValue", property: name } }
      : { values: [autoValue(property.value, variables)], list };
  }
  const optional = property.from === "typed" && property.optional;
  const start =
    property.from === "choice"
      ? property.options[0]
      : variables && !(isUpdate && optional)
        ? fillIn(property.value, variables)
        : undefined;
  const value = answer ?? mine?.text ?? start ?? "";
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

/**
 * What an image is called in `assets`, the folder of an article that had
 * the images `before` there, each with its hash by its name. One that was sent keeps its name,
 * and so does one edited in place, which others may show too, as a translation does; every
 * other gets one that none had. `shown` has the hashes of all the note shows now.
 */
const namesIn = (
  before: ReadonlyMap<string, string | undefined>,
  shown: ReadonlySet<string | undefined>,
) => {
  const left = new Map(before);
  const newName = assetNames([...left.keys()]);
  return (image: NotePath, content: ImageContent | undefined): string => {
    const usual = assetNames()(nameOf(image));
    const same = [...left.keys()].filter((name) =>
      // While it is not read, it is taken to be the one it was.
      content === undefined ? name === usual : left.get(name) === content.hash,
    );
    const isEdited = left.has(usual) && !shown.has(left.get(usual));
    const name = same.includes(usual) || (same.length === 0 && isEdited) ? usual : same[0];
    if (name === undefined) return newName(nameOf(image));
    left.delete(name);
    return name;
  };
};

/**
 * Where each image of the note goes in the folder of the article at `to`,
 * as the text comes to them, and that text, which `textWith` gives.
 */
const imagesOf = (
  { path, files, content, article }: PublicationOf,
  to: string,
  textWith: (place: PlaceImage) => PublishedText,
) => {
  const assets = `${to.slice(0, to.lastIndexOf("/") + 1)}assets/`;
  const find = ({ syntax, target }: Parameters<PlaceImage>[0]): NotePath | undefined => {
    if (files === undefined) return undefined;
    const image = (syntax === "wiki" ? resolveLink : resolveMarkdownDestination)(
      files,
      path,
      target,
    );
    // `![[a.png]]` is `a.png.md` where there is one, as in the editor, which shows no image then.
    return image !== undefined && isImagePath(image) ? image : undefined;
  };
  const before = new Map(
    article?.files?.flatMap((file) =>
      file.path.startsWith(assets) ? [[file.path.slice(assets.length), file.hash] as const] : [],
    ),
  );
  const shown = new Set<string | undefined>();
  if (before.size > 0) {
    textWith((embed) => {
      const image = find(embed);
      const hash = image && content(image)?.hash;
      if (hash !== undefined) shown.add(hash);
      return undefined;
    });
  }
  const nameFor = namesIn(before, shown);
  const images = new Map<NotePath, ArticleImage>();
  const text = textWith((embed) => {
    const image = find(embed);
    if (image === undefined) return undefined;
    const known = images.get(image);
    const read = known?.content ?? content(image);
    const at = known?.to ?? assets + nameFor(image, read);
    if (known === undefined) images.set(image, { path: image, to: at, content: read });
    return `./assets/${inDestination(nameOf(at))}`;
  });
  return { images: [...images.values()], text };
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

/**
 * The day and the English name the article at `to` got when it was published:
 * as the server kept them or, for one from before it did, as its place and
 * address have them, or the note.
 */
const gotThen = (
  { day, name }: PublishedArticle,
  { to, url }: { readonly to: string; readonly url: string },
  settings: PublishingSettings,
  own: (property: string) => Property | undefined,
): Pick<Known, "date" | "name"> => {
  const written = usableProperties(settings)
    .filter((property) => property.from === "auto" && property.value === "{date}")
    .map((property) => textIn(own(property.name)).slice(0, 10));
  const folder = /(?:^|\/)(?:\d{4}-\d{2}-\d{2}[-_])?([^/]+)\/[^/]*$/.exec(to)?.[1] ?? "";
  return {
    date: day ?? dayIn(to) ?? dayIn(url) ?? written.find(isDay),
    name:
      name ??
      nameIn(settings.path, to) ??
      nameIn(settings.url, url) ??
      (isArticleName(folder) && !isDay(folder) ? folder : undefined),
  };
};

/** What the note says of itself, and what there is to fill in from that. */
const readFor = (of: Omit<PublicationOf, "files" | "content">) => {
  const { path, settings, answers, article } = of;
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
  /** The title but for what the note's `title` says. */
  const usualTitle = typedTitle || heading || nfc(withoutNoteExtension(nameOf(path)));
  const title = typedTitle || textIn(own("title")) || usualTitle;
  const at = article && { to: textIn(own(PUBLISHED_TO)), url: textIn(own(PUBLISHED)) };
  const known: Known = {
    title,
    ...(at === undefined
      ? { date: of.day, name: of.name }
      : gotThen(article ?? {}, at, settings, own)),
  };
  return { note, read, own, properties, start, heading, asksTitle, usualTitle, title, at, known };
};

/** A property as Kushi filled it in without asking (自動帶入). */
export type FilledIn = { readonly name: string; readonly value: string };

/** Those among `changes`. */
export const filledIn = (changes: readonly PropertyChange[]): FilledIn[] =>
  changes.flatMap(({ name, filledIn: value }) => (value === undefined ? [] : [{ name, value }]));

/**
 * What taking its article down (取消發布) leaves of the note `text`, which
 * says it is published, and the name the article had: gone are what says so, and
 * each property Kushi `filled` in without asking, unless the note says something else
 * there by now, as then the person wrote it. Where that was not kept, it is what
 * the settings would fill in.
 */
export const unpublishingOf = (of: {
  readonly path: NotePath;
  readonly text: string;
  readonly settings: PublishingSettings;
  readonly article: PublishedArticle;
  readonly filled: readonly FilledIn[] | undefined;
}): { readonly name: string | undefined; readonly changes: readonly PropertyChange[] } => {
  const { note, own, properties, usualTitle, known } = readFor({
    ...of,
    ...{ day: "", name: "", answers: new Map() },
  });
  const filled =
    of.filled ??
    properties.flatMap((property) => {
      if (property.from !== "auto") return [];
      // The note's own `title` is not to be compared with itself.
      const title = property.name === "title" ? usualTitle : known.title;
      const variables = fillWith(property.value, { ...known, title });
      const { name } = property;
      return variables ? [{ name, value: autoValue(property.value, variables).text }] : [];
    });
  const unchanged = filled.filter(({ name, value }) => {
    const values = own(name)?.value?.values;
    return values?.length === 1 && values[0]?.text === value;
  });
  return {
    name: known.name,
    changes: [...unchanged.map(({ name }) => name), PUBLISHED, PUBLISHED_TO].map((name) =>
      removingProperty(note, name),
    ),
  };
};

/** What publishing a note as `of` says comes to. */
export const publicationOf = (of: PublicationOf): Publication => {
  const { settings, answers } = of;
  const { note, read, own, properties, start, heading, asksTitle, title, at, known } = readFor(of);
  const filled = properties.map((property) => ({
    property,
    ...fill(property, own(property.name), known, answers.get(property.name), at !== undefined),
  }));
  /** The rule a property is set up with, where that has the title in it. */
  const titleRule = (property: ArticleProperty): string | undefined =>
    property.from !== "choice" && property.value.includes("{title}") ? property.value : undefined;
  // Set up to have it, a property is the title whatever the note says there.
  const titles = filled.flatMap(({ property, values }) =>
    values !== undefined && (property.name === "title" || titleRule(property) !== undefined)
      ? [{ property, text: values.map((value) => value.text).join(", ") }]
      : [],
  );
  const isTitleSent = titles.length > 0;
  const titled = titles.find(({ property }) => property.name === "title" || property === asksTitle);
  const otherThan = (said: string): OtherTitle | undefined => {
    const other = titles.find(({ property, text }) => {
      const rule = titleRule(property);
      const variables = rule === undefined ? undefined : fillWith(rule, { ...known, title: said });
      const asRuled = variables && rule !== undefined ? fillIn(rule, variables) : said;
      return text !== said && text !== asRuled;
    });
    return other && { heading: said, title: other.text, property: other.property.name };
  };
  const eol = note.lines[0]?.ending === "\r\n" ? "\r\n" : "\n";
  const sent = filled.flatMap(({ property, values, list = false }) =>
    values === undefined ? [] : [{ name: property.name, values, list }],
  );
  const written = sent.flatMap((each) => propertyLines(each.name, each.values, each.list));
  const rules: Variables = { title, date: of.day, name: of.name };
  const to = at?.to ?? fillIn(settings.path, rules);
  const { images, text: body } = imagesOf(of, to, (place) =>
    publishedText(note, start, isTitleSent && heading !== undefined, place),
  );
  const bodyText = serializeNoteText(body.note);
  // Without properties of its own, a line `---` at the top would open some.
  const top =
    written.length > 0 ? ["---", ...written, "---", ""] : /^---/.test(bodyText) ? [""] : [];
  const text = top.map((line) => line + eol).join("") + bodyText;
  const url = at?.url ?? fillIn(settings.url, rules);
  const obstacles: Obstacle[] = [];
  if (!isSetUp(settings)) obstacles.push({ _tag: "NotSetUp" });
  if (at !== undefined) {
    if (!isUpdatedAt(to)) {
      obstacles.push({ _tag: "BadPlace", place: to });
    }
  } else if (textIn(own(PUBLISHED_TO)) !== "") obstacles.push({ _tag: "AlreadyPublished" });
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
  if (at === undefined && (!isArticleName(of.name) || (isSetUp(settings) && !isArticlePath(to)))) {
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
    name: known.name,
    text,
    properties: sent.map((each) => ({
      name: each.name,
      values: each.values.map((value) => value.text),
    })),
    body: bodyText,
    images,
    title: isTitleSent ? (titled?.text ?? title) : undefined,
    otherTitle: heading === undefined || heading === "" ? undefined : otherThan(heading),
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
        values === undefined || isOwn === true
          ? []
          : [
              {
                ...change(property.name, values, list),
                ...(property.from === "auto" ? { filledIn: values[0]?.text ?? "" } : {}),
              },
            ],
      ),
      ...(at === undefined
        ? [change(PUBLISHED, [textValue(url)]), change(PUBLISHED_TO, [textValue(to)])]
        : []),
    ],
  };
};
