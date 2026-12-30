/**
 * The images (圖片) sent with an article: how many and how large they may be,
 * and what their files are called, in the folder `assets` beside it.
 */
import { nfc, splitExtension } from "../vault/index.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";

/**
 * The largest image, in bytes: 20 MB. It goes to GitHub as base64, a third
 * larger, in one request that has 30 seconds, and stays in the repo for good.
 */
export const MAX_IMAGE_BYTES = 20_000_000;
/** The most all of an article's may have together, in bytes: 100 MB, a few minutes of sending at worst. */
export const MAX_IMAGES_BYTES = 100_000_000;
/** The most images of an article: each is a request, and GitHub takes 80 a minute that make something. */
export const MAX_IMAGES = 50;

/** The most bytes of a name before its extension; git's and most file systems' limit is 255 for all of it. */
const MAX_STEM_BYTES = 200;

/** What a file's name cannot have on some computer, or an address not without becoming something else on some site. */
const UNSAFE = /[\\/:*?"<>|#%&\p{Cc}\p{Cf}\p{Cs}]/gu;

const cutTo = (text: string, bytes: number): string => {
  let left = text;
  while (encodeUtf8(left).byteLength > bytes) left = left.replace(/.$/su, "");
  return left;
};

/**
 * Gives each image, asked for by the name it has in the vault, one no other
 * has in `assets`, nor is among `used`: some file systems and sites tell no case apart.
 */
export const assetNames = (used: readonly string[] = []): ((name: string) => string) => {
  const taken = new Set(used.map((name) => name.toLowerCase()));
  return (name) => {
    const [stem, extension] = splitExtension(nfc(name).replace(UNSAFE, "-"));
    const short = cutTo(stem, MAX_STEM_BYTES);
    for (let count = 1; ; count += 1) {
      const given = `${short}${count === 1 ? "" : `-${count}`}${extension}`;
      if (taken.has(given.toLowerCase())) continue;
      taken.add(given.toLowerCase());
      return given;
    }
  };
};

/** `name` as a Markdown destination writes it. Letters of any language stay, so it can be read. */
export const inDestination = (name: string): string =>
  name.replace(/[\s^`{}[\]()']/gu, (char) =>
    char.charCodeAt(0) < 0x80
      ? `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`
      : encodeURIComponent(char),
  );
