// What git calls a file's content: the SHA-1 of its length and the content.
import { asGitBlob } from "@kushi/core/core/publishing/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";

const hexOf = (digest: ArrayBuffer): string =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** The hash git gives what is in `stored`, read through without being kept. */
export const gitBlobIn = async (stored: Pick<R2ObjectBody, "body" | "size">): Promise<string> => {
  const digest = new crypto.DigestStream("SHA-1");
  const writer = digest.getWriter();
  await writer.write(encodeUtf8(`blob ${stored.size}\0`));
  writer.releaseLock();
  await stored.body.pipeTo(digest);
  return hexOf(await digest.digest);
};

/** The same of `text`. */
export const gitBlobOf = async (text: string): Promise<string> =>
  hexOf(await crypto.subtle.digest("SHA-1", asGitBlob(text)));
