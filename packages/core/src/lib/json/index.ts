import { type Result, tryCatch } from "../result/index.ts";

/** The text is not JSON. */
export class NotJson {
  readonly _tag = "NotJson";
}

/** What `text`, a file's, holds as JSON. Another app may have put a BOM in front, which JSON does not take. */
export const parseJson = (text: string): Result<unknown, NotJson> =>
  tryCatch(
    (): unknown => JSON.parse(text.replace(/^\uFEFF/, "")),
    () => new NotJson(),
  );

/** What JSON's escapes of one letter stand for, those of a line and the like as a space. */
const unescaped = (_: string, hex: string | undefined, letter: string): string => {
  if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
  return "bfnrt".includes(letter) ? " " : letter;
};

/** `text`, which may be broken JSON, with its escapes taken for what they stand for: to look for a path in, which has no line break. */
export const unescapedJson = (text: string): string =>
  text.includes("\\") ? text.replaceAll(/\\(?:u([\da-f]{4})|(.))/giu, unescaped) : text;
