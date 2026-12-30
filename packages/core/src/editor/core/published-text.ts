/**
 * What a note's text becomes for a site (發布), where nothing else of the
 * vault is: links to its files are plain text, and so are the files it embeds.
 */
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
  /** The images of the vault in it, as written: they stay as they are. */
  readonly images: readonly string[];
  /** Any images in the title left out, which would be gone with it. */
  readonly titleImages: readonly string[];
  /** Files named in ways Kushi does not turn into anything: in an `<img>`, or apart from where they are used (`[a]: b.png`). */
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

/** A link or embed of a line that becomes the plain text `says`. */
type Plain = { readonly from: number; readonly says: string; readonly isEmbed: boolean };

/** The source of an `<img>`, wherever its quotes are. */
const HTML_IMAGE = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

/** A link's destination on a line of its own, by a label used elsewhere: no footnote. */
const DEFINITION = /^[ \t>]*\[(?!\^)([^[\]]+)\]:[ \t]*(?:<([^<>\n]*)>|(\S+))/gm;

const isElsewhere = (address: string): boolean =>
  SCHEME.test(address) || /^(?:#|\/\/)/.test(address);

/** The files named from line `from` of `note` on, outside code, in ways its links and embeds are not read by. */
const unconvertedIn = (note: NoteText, from: number): readonly string[] => {
  const lines = note.lines.slice(from).map((line) => line.text);
  if (!/<img|\]:/i.test(lines.join("\n"))) return [];
  const text = lines
    .map((line, index) => {
      const { kind, spans } = describeNoteLine(note, from + index);
      if (kind === "code-block") return "";
      return spans
        .filter(({ styles }) => !styles.includes("code"))
        .map((span) => line.slice(span.from, span.to))
        .join("");
    })
    .join("\n");
  const isUsed = (label: string) => text.toLowerCase().split(`[${label.toLowerCase()}]`).length > 2;
  const named = [
    ...[...text.matchAll(HTML_IMAGE)].map(([, one, two, three]) => one ?? two ?? three ?? ""),
    ...[...text.matchAll(DEFINITION)].flatMap(([, label = "", one, two]) =>
      isUsed(label) ? [one ?? two ?? ""] : [],
    ),
  ];
  return [...new Set(named.filter((each) => each !== "" && !isElsewhere(each)))];
};

/**
 * `note` from line `start` on, whose links to other files are plain text: none
 * in a code block or a code span. Without that line where it is the title,
 * `leftOut`, which another place has.
 */
export const publishedText = (note: NoteText, start: number, leftOut: boolean): PublishedText => {
  const images = new Set<string>();
  const titleImages = new Set<string>();
  const plain: Plain[] = [];
  const replacements = note.lines.flatMap(({ text }, line): Replacement[] => {
    if (line < start || !text.includes("[")) return [];
    const description = describeNoteLine(note, line);
    const found: Plain[] = [];
    const cuts: Cut[] = [];
    for (const { syntax, target } of embedsOf(description)) {
      if (leftOut && line === start) titleImages.add(target);
      else if (syntax !== "web") images.add(target);
    }
    for (const link of linksOf(description)) {
      if (staysLink(link)) continue;
      // `![a](b.pdf)`: a file embedded that is no image, which reads as a link with a `!`.
      const isEmbed = link.kind === "external" && text[link.from - 1] === "!";
      const from = link.from - (isEmbed ? 1 : 0);
      found.push({ from, says: textOf(text, link), isEmbed });
      cuts.push({ from, to: link.from, text: "" }, ...cutsOf(link));
    }
    for (const embed of description.fileEmbeds ?? []) {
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
  const lines = withReplacements(note, replacements).lines.slice(start + (leftOut ? 1 : 0));
  const first = lines.findIndex((line) => line.text.trim() !== "");
  return {
    // A task's ID (`Line.taskLink`) is Kushi's own.
    note: {
      lines: first === -1 ? [] : lines.slice(first).map(({ text, ending }) => ({ text, ending })),
    },
    links: said(false),
    embeds: said(true),
    images: [...images],
    titleImages: [...titleImages],
    unconverted: unconvertedIn(note, start),
  };
};
