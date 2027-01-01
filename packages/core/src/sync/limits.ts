// How large a file a Kushi server takes. The same on every deployment: the
// server checks before it writes, and a client checks with the same numbers
// before it sends, though the server's word is final. Tests make them small
// (`SizeLimits`), so they need not send 100 MB.
import { isCanvas, isNote } from "../core/vault/index.ts";
import { decodeUtf8 } from "../lib/utf8/index.ts";

/**
 * The largest attachment (附件), in bytes: 100 MB, the largest request body
 * Cloudflare's Free and Pro plans let through.
 */
export const MAX_ATTACHMENT_BYTES = 100_000_000;

/**
 * The largest note, in bytes of UTF-8: 1.5 MB, within the 2 MB a row of a
 * Durable Object's SQLite holds (a note's row, and each of its history
 * versions, holds its whole text beside its path).
 */
export const MAX_NOTE_BYTES = 1_500_000;

/**
 * The largest upload without a `Kushi-Hash` header, in bytes: 32 MB. Without
 * the hash the server reads the whole body to hash it itself; within the
 * 32 MiB one Durable Object RPC carries.
 */
export const MAX_UNHASHED_UPLOAD_BYTES = 32_000_000;

/** The limits a server holds uploads to, in bytes. */
export type SizeLimits = {
  readonly attachment: number;
  readonly note: number;
  readonly unhashedUpload: number;
};

/** The limits of every deployment. */
export const SIZE_LIMITS: SizeLimits = {
  attachment: MAX_ATTACHMENT_BYTES,
  note: MAX_NOTE_BYTES,
  unhashedUpload: MAX_UNHASHED_UPLOAD_BYTES,
};

/**
 * The limit `content` at `path` is over, or undefined when it is within its
 * limit. A note is a `.md` file in UTF-8 and is held to the note's limit; any
 * other file, a `.md` file that is not UTF-8 too, is an attachment. The
 * limit for uploads without a hash is the server's to check, not this.
 */
export const exceededLimit = (
  path: string,
  content: Uint8Array,
  limits: SizeLimits,
): number | undefined => {
  const size = content.byteLength;
  if (size > limits.note && isNote(path) && decodeUtf8(content)._tag === "Ok") return limits.note;
  return size > limits.attachment ? limits.attachment : undefined;
};

/**
 * The limit `content`, which Kushi's own editor writes at `path`, is over.
 * As `exceededLimit`, but a canvas (白板) is held to a note's limit too: a
 * larger one the server keeps as an attachment, where every save of the many
 * drawing makes would stay for months. One that large is only read.
 */
export const exceededEditLimit = (
  path: string,
  content: Uint8Array,
  limits: SizeLimits,
): number | undefined =>
  isCanvas(path) && content.byteLength > limits.note
    ? limits.note
    : exceededLimit(path, content, limits);

const SIZE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** A size in the unit it is written in: 1.5 and MB. */
export type SizeInUnit = {
  readonly value: number;
  readonly unit: (typeof SIZE_UNITS)[number];
};

/**
 * A size in bytes in the largest unit it fills, in powers of 1000, as the
 * limits are set. Not rounded: how the number is written is the app's.
 */
export const inSizeUnit = (bytes: number): SizeInUnit => {
  let value = bytes;
  let unit: SizeInUnit["unit"] = "B";
  for (const larger of SIZE_UNITS.slice(1)) {
    if (value < 1000) break;
    value /= 1000;
    unit = larger;
  }
  return { value, unit };
};
