/**
 * What a file Kushi names itself is called, so that Windows, macOS and Linux
 * can all store it and `[[ ]]` can link to it. Not for files imported (匯入):
 * notes among those link to the others by the names they have.
 */
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import { childPath, folderOf, nameOf, nfc, type NotePath, splitExtension } from "./note-path.ts";

/**
 * What a file's name cannot have on some computer, or an address not without
 * becoming something else on some site: the inside of a character class.
 */
export const UNSAFE_IN_NAMES = String.raw`\\\/:*?"<>|#%&\p{Cc}\p{Cf}\p{Cs}`;

/** The most bytes of a name before its extension; git's and most file systems' limit is 255 for all of it. */
export const MAX_STEM_BYTES = 200;

/** As many of `pieces`, from the first, as take no more than `bytes` together. */
export const fitting = (pieces: Iterable<string>, bytes: number): string => {
  let fits = "";
  let size = 0;
  for (const piece of pieces) {
    size += encodeUtf8(piece).byteLength;
    if (size > bytes) break;
    fits += piece;
  }
  return fits;
};

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const cutTo = (stem: string, bytes: number): string =>
  fitting(
    Array.from(graphemes.segment(stem), ({ segment }) => segment),
    bytes,
  );

/** What joins one emoji of several, and the letters of a flag, which are format characters too: `$1`. */
const JOINS_EMOJI = String.raw`(?<=\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]?)\u{200D}(?=\p{Extended_Pictographic})|(?<=\u{1F3F4})[\u{E0020}-\u{E007E}]+\u{E007F}`;

/** Those, and `^`, `[` and `]`, which break a link. */
const UNSAFE = new RegExp(`(${JOINS_EMOJI})|[${UNSAFE_IN_NAMES}\\^\\[\\]]`, "gu");

const EVERY_SPACE = /[\p{Zs}\p{Zl}\p{Zp}]/gu;

/** Not at the end on Windows; a file with a period at the start is hidden, from Kushi too. */
const trimmed = (name: string): string => name.replace(/^[ .]+|[ .]+$/gu, "");

/** Nothing but an extension: `$1`. */
const ONLY_EXTENSION = /^[ .]*\.([^ .]+)[ .]*$/u;

/** The names Windows keeps for devices, whatever comes after the first period. */
const DEVICE = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?= *(?:\.|$))/iu;

/** `name` as every system can store it, its extension kept; one that is already stays as it is. */
export const portableName = (name: string): string => {
  const safe = nfc(name)
    .replace(EVERY_SPACE, " ")
    .replace(UNSAFE, (_, joins: string | undefined) => joins ?? "-")
    .replace(ONLY_EXTENSION, "image.$1");
  const [stem, extension] = splitExtension(trimmed(safe));
  const short = trimmed(cutTo(trimmed(stem).replace(DEVICE, "$1_"), MAX_STEM_BYTES));
  // Cut short, it may be one of them after all.
  return `${short === "" ? "image" : short.replace(DEVICE, "$1_")}${extension}`;
};

/** `name`, or the first of `name 2`, `name 3` and so on that is not taken. */
export const nextFreeName = (name: string, isTaken: (name: string) => boolean): string => {
  for (let count = 1; ; count += 1) {
    const given = numberedName(name, count);
    if (!isTaken(given)) return given;
  }
};

/** `path`, or in the same folder the first of its `nextFreeName`s whose path is not taken. */
export const nextFreePath = (path: NotePath, isTaken: (path: NotePath) => boolean): NotePath => {
  const folder = folderOf(path);
  return childPath(
    folder,
    nextFreeName(nameOf(path), (name) => isTaken(childPath(folder, name))),
  );
};

/** The `count`th name of those a file to be called `name` can have: `name` itself first. */
export const numberedName = (name: string, count: number): string => {
  if (count === 1) return name;
  const [stem, extension] = splitExtension(name);
  const number = ` ${count}`;
  return `${trimmed(cutTo(stem, MAX_STEM_BYTES - number.length))}${number}${extension}`;
};

/** What an image that comes with no name of its own is called, as Obsidian does: by the time on this device, in every language. */
export const pastedImageName = (at: Date, extension: string): string => {
  const two = (part: number) => String(part).padStart(2, "0");
  const date = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  return `Pasted image ${date}${time}.${extension}`;
};
