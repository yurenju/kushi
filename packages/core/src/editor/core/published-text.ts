/**
 * What a note's text becomes for a site (發布), where nothing else of the
 * vault is: links to its files are plain text, and so are the files it
 * embeds, but for images, which go along.
 */
import { markdownDestinationPath } from "../../core/links/index.ts";
import { isImagePath } from "../../core/vault/index.ts";
import type { Embed, Link } from "./inline.ts";
import { SCHEME } from "./inline.ts";
import { describeLine, embedsOf, type LineDescription } from "./line-description.ts";
import { type Replacement, withReplacements } from "./link-rewrite.ts";
import { describeNoteLine } from "./note-context.ts";
import type { NoteText } from "./note-text.ts";

export type PublishedText = {
  readonly note: NoteText;
  /** What the links and embeds now plain text say, each once, in order. */
  readonly links: readonly string[];
  readonly embeds: readonly string[];
  /** The images of the vault that are nowhere (`place`), as written: they stay as they are. */
  readonly unplaced: readonly string[];
  /** Any images in the title left out, which would be gone with it. */
  readonly titleImages: readonly string[];
  /** Files still named in ways Kushi does not turn into anything: in HTML, over two lines, or apart from where they are used (`[a]: b.png`). */
  readonly unconverted: readonly string[];
};

type Cut = { readonly from: number; readonly to: number; readonly text: string };

/** What takes the source of `link` away and leaves its text, as it is drawn while collapsed. */
const cutsOf = (link: Link): readonly Cut[] => [
  { from: link.from, to: link.text.from, text: "" },
  ...(link.kind === "internal" ? link.separators.map((at) => ({ ...at, text: " › " })) : []),
  { from: link.text.to, to: link.to, text: "" },
];

/** Whether `link` goes somewhere on a site: an address, or a heading of the page itself. */
const staysLink = (link: Link): boolean =>
  link.kind === "external" && (SCHEME.test(link.url) || /^(?:#|\/\/|$)/.test(link.url));

const linksOf = ({ spans }: LineDescription): readonly Link[] => [
  ...new Set(spans.flatMap((span) => (span.link === undefined ? [] : [span.link]))),
];

/** The images in the words of `link`, which is in `text`: `[![[a.png]]](https://…)`, read as a link alone. */
const embedsInLink = (text: string, { text: { from, to } }: Link): readonly Embed[] =>
  embedsOf(describeLine(text.slice(from, to))).map((embed) => ({
    ...embed,
    from: embed.from + from,
    to: embed.to + from,
    destination: { from: embed.destination.from + from, to: embed.destination.to + from },
  }));

/** `text` with `cuts` made. */
const cut = (text: string, cuts: readonly Cut[]): string =>
  cuts
    .toSorted((one, other) => other.from - one.from || other.to - one.to)
    .reduce((left, { from, to, text: by }) => left.slice(0, from) + by + left.slice(to), text);

/** The text of `link`, which is in `text`, by itself. */
const textOf = (text: string, link: Link): string =>
  cut(text.slice(0, link.to), cutsOf(link)).slice(link.from);

/** What an embed (`![[note]]`) says once it is plain text: as the link it is without its `!`. */
const embedText = (text: string, { from, to }: Embed): string => {
  const source = text.slice(from + 1, to);
  const [link] = linksOf(describeLine(source));
  return link === undefined ? "" : textOf(source, link);
};

/** Where the text finds the image `embed` shows, as a Markdown destination; undefined where it does not. */
export type PlaceImage = (embed: Pick<Embed, "syntax" | "target">) => string | undefined;

/** The size after an image's words, and the `|` before it, which a table's cell writes `\|`. */
const SIZE = /\\?\|[1-9]\d*(?:x[1-9]\d*)?$/;

/**
 * What makes `embed`, in `text`, a standard Markdown image at `to`: with the
 * words the note has for it, none where it has none, and without its size,
 * which Markdown has no way to say.
 */
const imageCuts = (text: string, embed: Embed, to: string): readonly Cut[] => {
  if (embed.syntax === "wiki") {
    const inside = text.slice(embed.destination.to, embed.to - 2);
    const bar = inside.indexOf("|");
    const words = bar === -1 ? "" : inside.slice(bar).replace(SIZE, "").slice(1);
    const alt = words.replace(/\\?([|`<\\])/g, "\\$1");
    return [{ from: embed.from, to: embed.to, text: `![${alt}](${to})` }];
  }
  const altEnd = text.indexOf("]", embed.from);
  const size = SIZE.exec(text.slice(embed.from + 2, altEnd))?.[0].length ?? 0;
  return [
    { from: altEnd - size, to: altEnd, text: "" },
    { ...embed.destination, text: to },
  ];
};

/** `embed` if it is of an image: with a `\` after its name too, which is a table's `\|` and not read as one. */
const imageIn = (embed: Embed): Embed | undefined => {
  const target = embed.target.replace(/\\$/, "");
  return isImagePath(target) ? { ...embed, target } : undefined;
};

/** A link or embed of a line that becomes the plain text `says`. */
type Plain = { readonly from: number; readonly says: string; readonly isEmbed: boolean };

const isElsewhere = (address: string): boolean =>
  SCHEME.test(address) || /^(?:#|\/\/)/.test(address);

/** Whether `address` is of an image, whatever is asked of it (`a.png?raw=1`). */
const isImage = (address: string): boolean =>
  isImagePath(markdownDestinationPath(address.replace(/[?#].*$/, "")));

/** An HTML tag, over lines or not: a `>` in quotes does not end it. */
const TAG = /<[a-z][\w-]*(?:"[^"]*"|'[^']*'|[^"'<>])*>/gi;
const ATTRIBUTE = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
/** An address in a `srcset`, and the size after it. */
const IN_SRCSET = /([^\s,]\S*)(?:\s+[\d.]+[wxh])?/g;

/** The files `tag` shows, and an image it links to; another link may well be to a page of the site. */
const filesInTag = (tag: string): readonly string[] =>
  [...tag.matchAll(ATTRIBUTE)].flatMap(([, name = "", one, two, three]) => {
    const value = (one ?? two ?? three ?? "").trim();
    switch (name.toLowerCase()) {
      case "src":
      case "poster":
        return [value];
      case "srcset":
        return [...value.matchAll(IN_SRCSET)].map(([, address = ""]) => address.replace(/,$/, ""));
      case "href":
        return isImage(value) ? [value] : [];
      default:
        return [];
    }
  });

/** The end of a line, and what a quote has before the next. */
const NEXT_LINE = String.raw`[ \t]*(?:\n[ \t>]*)?`;
const DESTINATION = String.raw`(?:<([^<>\n]*)>|((?:\\.|[^\s()<>\\]|\([^\s()]*\))+))`;

/** A link's destination by a label used elsewhere, on that line or the next: no footnote. */
const DEFINITION = new RegExp(
  String.raw`^[ \t>]*\[(?!\^)([^[\]]+)\]:${NEXT_LINE}(?:<([^<>\n]*)>|(\S+))(?=[ \t]*$|[ \t]+["'(])`,
  "gm",
);

/** Where an image or a link goes, whatever its words are; the first group is the `)` of an image that is a link. */
const TARGET = new RegExp(
  String.raw`(\)\s*|[^\\]|^)\]\(${NEXT_LINE}${DESTINATION}(?=[\s>]*["'()])`,
  "g",
);

/** An embed with brackets in its name. */
const WIKI_IMAGE = /!\[\[([^\n]*?)\]\]/g;

/**
 * The files that `note`, whose links and images are what they become, still
 * names from line `from` on, outside code, but for those `known`. No
 * parser of Markdown and HTML: it looks for what is left of an image.
 */
const unconvertedIn = (
  note: NoteText,
  from: number,
  known: ReadonlySet<string>,
): readonly string[] => {
  const lines = note.lines.slice(from).map((line) => line.text);
  if (!/<[a-z]|\]:|\]\(|!\[\[/i.test(lines.join("\n"))) return [];
  const text = lines
    .map((line, index) => {
      const { kind, spans } = describeNoteLine(note, from + index);
      if (kind === "code-block") return "";
      return spans
        .map((span) => (span.styles.includes("code") ? " " : line.slice(span.from, span.to)))
        .join("");
    })
    .join("\n");
  const isUsed = (label: string) => text.toLowerCase().split(`[${label.toLowerCase()}]`).length > 2;
  const isKnown = (file: string) => known.has(file) || known.has(markdownDestinationPath(file));
  const named = [
    ...[...text.matchAll(TAG)].flatMap(([tag]) => filesInTag(tag)),
    ...[...text.matchAll(DEFINITION)].flatMap(([, label = "", one, two]) =>
      isUsed(label) ? [one ?? two ?? ""] : [],
    ),
    ...[...text.matchAll(TARGET)].flatMap(([, before = "", one, two]) => {
      const file = (one ?? two ?? "").replace(/\\([!-/:-@[-`{-~])/g, "$1");
      return (before.startsWith(")") || isImage(file)) && !isKnown(file) ? [file] : [];
    }),
    ...[...text.matchAll(WIKI_IMAGE)].flatMap(([, inside = ""]) => {
      const file = inside.replace(/\\?[|#].*$/, "");
      return isImage(file) && !isKnown(file) ? [file] : [];
    }),
  ];
  return [...new Set(named.filter((each) => each !== "" && !isElsewhere(each)))];
};

/**
 * `note` from line `start` on, whose links to other files are plain text: none
 * in a code block or a code span. Its images are where `place` says. Without that line where it is the title,
 * `leftOut`, which another place has.
 */
export const publishedText = (
  note: NoteText,
  start: number,
  leftOut: boolean,
  place: PlaceImage,
): PublishedText => {
  const unplaced = new Set<string>();
  const titleImages = new Set<string>();
  /** Where the images that go along are, as the text names them now. */
  const placed = new Set<string>();
  const plain: Plain[] = [];
  const replacements = note.lines.flatMap(({ text }, line): Replacement[] => {
    if (line < start || !text.includes("[")) return [];
    const description = describeNoteLine(note, line);
    const found: Plain[] = [];
    const cuts: Cut[] = [];
    const showImage = (embed: Embed) => {
      const { syntax, target } = embed;
      if (leftOut && line === start) titleImages.add(target);
      else if (!isElsewhere(target)) {
        const to = place(embed);
        if (to !== undefined) {
          placed.add(to);
          cuts.push(...imageCuts(text, embed, to));
        } else unplaced.add(syntax === "wiki" ? target : markdownDestinationPath(target));
      }
    };
    embedsOf(description).forEach(showImage);
    for (const link of linksOf(description)) {
      if (link.kind === "external") embedsInLink(text, link).forEach(showImage);
      if (staysLink(link)) continue;
      // `![a](b.pdf)`: a file embedded that is no image, which reads as a link with a `!`.
      const isMarkdownEmbed = link.kind === "external" && text[link.from - 1] === "!";
      // An image Kushi reads as none (`![a [b]](c.png)`, `![](c.png?raw=1)`) is left for `unconvertedIn`.
      if (isMarkdownEmbed && isImage(link.url)) continue;
      const from = link.from - (isMarkdownEmbed ? 1 : 0);
      const isEmbed = isMarkdownEmbed || (link.kind === "internal" && link.embed === true);
      found.push({ from, says: textOf(text, link), isEmbed });
      cuts.push({ from, to: link.from, text: "" }, ...cutsOf(link));
    }
    for (const embed of description.fileEmbeds ?? []) {
      const image = imageIn(embed);
      if (image !== undefined) {
        showImage(image);
        continue;
      }
      const says = embedText(text, embed);
      found.push({ from: embed.from, says, isEmbed: true });
      cuts.push({ from: embed.from, to: embed.to, text: says });
    }
    plain.push(...found.toSorted((one, other) => one.from - other.from));
    return cuts
      .filter(({ from, to }) => to > from)
      .toSorted((one, other) => one.from - other.from)
      .map((each) => ({ line, ...each }));
  });
  const said = (embeds: boolean) => [
    ...new Set(
      plain.flatMap(({ says, isEmbed }) => (isEmbed === embeds && says !== "" ? [says] : [])),
    ),
  ];
  const replaced = withReplacements(note, replacements);
  const lines = replaced.lines.slice(start + (leftOut ? 1 : 0));
  const first = lines.findIndex((line) => line.text.trim() !== "");
  return {
    // A task's ID (`Line.taskLink`) is Kushi's own.
    note: {
      lines: first === -1 ? [] : lines.slice(first).map(({ text, ending }) => ({ text, ending })),
    },
    links: said(false),
    embeds: said(true),
    unplaced: [...unplaced],
    titleImages: [...titleImages],
    unconverted: unconvertedIn(replaced, start, new Set([...placed, ...unplaced, ...titleImages])),
  };
};
