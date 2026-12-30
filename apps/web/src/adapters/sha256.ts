// SHA-256 in the browser, by Web Crypto: native and fast on large
// attachments, where `@kushi/core`'s pure-JS one would hold the main thread.
// And git's own hash of a text.
import { asGitBlob } from "@kushi/core/core/publishing/index.ts";

const digestHex = async (algorithm: string, content: Uint8Array<ArrayBuffer>): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest(algorithm, content)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

/** The SHA-256 of `content` in 64 lowercase hex digits, as `@kushi/core`'s `sha256Hex` gives it. */
export const sha256Hex = (content: Uint8Array<ArrayBuffer>): Promise<string> =>
  digestHex("SHA-256", content);

/** What git calls a file with `text` in it: its blob's hash. */
export const gitBlobOf = (text: string): Promise<string> => digestHex("SHA-1", asGitBlob(text));
