import { nameOf, splitExtension } from "./note-path.ts";

/** The files an embed draws as images: MIME type by extension, in lower case. */
const IMAGE_MIME_TYPES: ReadonlyMap<string, string> = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["svg", "image/svg+xml"],
  ["avif", "image/avif"],
  ["bmp", "image/bmp"],
]);

/**
 * The MIME type of the image the file at `path` holds, told by its
 * extension (a name before the dot, case aside), or undefined when it is
 * not an image. An SVG is drawn only with its own.
 */
export const imageMimeTypeOf = (path: string): string | undefined =>
  IMAGE_MIME_TYPES.get(splitExtension(nameOf(path))[1].slice(1).toLowerCase());

/** Whether `path` names an image, by its extension. */
export const isImagePath = (path: string): boolean => imageMimeTypeOf(path) !== undefined;

/** Extensions of files that are neither images here nor notes, in lower case, as people keep them beside their notes. */
const OTHER_EXTENSIONS: ReadonlySet<string> = new Set(
  [
    "pdf canvas base txt rtf csv tsv json xml yaml yml html htm epub",
    "doc docx xls xlsx ppt pptx odt ods odp pages numbers",
    "mp3 wav m4a ogg oga opus flac aac 3gp mp4 m4v mov webm ogv mkv avi",
    "zip 7z rar gz tar heic heif tif tiff ico psd ai",
  ].flatMap((some) => some.split(" ")),
);

/**
 * Whether what `written` in a link names is told by its extension to be a
 * file that is no note. A dot may as well be in a note's name (`Node.js`),
 * so only the extensions known here count. A `\` at its end is a table's
 * `\|`, not part of it.
 */
export const isOtherFilePath = (written: string): boolean => {
  const path = written.replace(/\\$/, "");
  const dot = path.lastIndexOf(".");
  const extension = dot === -1 ? "" : path.slice(dot + 1).toLowerCase();
  return OTHER_EXTENSIONS.has(extension) || IMAGE_MIME_TYPES.has(extension);
};
