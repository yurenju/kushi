// Writes the files of a vault out of its database, as a Kushi server keeps it
// (apps/server/src/vault/migrations.ts) and Cloudflare exports it: how a
// vault whose data is broken gets out (docs/security.md, 救回資料).
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** An attachment: its content is in R2, under its hash, and goes to `file`. */
export type Attachment = { readonly hash: string; readonly file: string };

/** A file that is in the vault and could not be written here. */
export type NotWritten = { readonly file: string; readonly why: string };

export type WrittenFiles = {
  /** How many files were written with the text the database has. */
  readonly texts: number;
  readonly folders: number;
  readonly attachments: readonly Attachment[];
  readonly notWritten: readonly NotWritten[];
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** On Windows, `a:b` would become a hidden stream of the file `a` instead of a file. */
const WINDOWS_CANNOT_HOLD = /[<>:"|?*]|[. ](?:\/|$)/;

/**
 * Writes `content` to `file`, and tells why when it could not. Never over a
 * file that is there: a disk that takes `Note.md` and `note.md` for one file
 * would lose the first.
 */
const writeNew = (file: string, content: string | Uint8Array): NotWritten | undefined => {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, { flag: "wx" });
    return undefined;
  } catch (error) {
    return { file, why: messageOf(error) };
  }
};

/** Writes an attachment's `content`, when it is what its hash says. */
export const writeAttachment = (
  { hash, file }: Attachment,
  content: Uint8Array,
): NotWritten | undefined =>
  createHash("sha256").update(content).digest("hex") === hash
    ? writeNew(file, content)
    : { file, why: `What R2 gave is not the content with the hash ${hash}.` };

/**
 * Writes the notes, canvases, tasks and folders of the vault in `database`
 * into `folder`, which must be empty or not there yet. Gives the attachments,
 * which the database has no content of, and what this disk would not take.
 */
export const writeVaultFiles = (
  database: string,
  folder: string,
  platform: NodeJS.Platform = process.platform,
): WrittenFiles => {
  const root = resolve(folder);
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const rows = db
      .prepare("SELECT path, kind, hash, text FROM files ORDER BY path")
      .all()
      .map(({ path, kind, hash, text }) => {
        const file = resolve(root, String(path));
        if (!file.startsWith(root + sep)) throw new Error(`"${String(path)}" is not in a vault.`);
        return { path: String(path), file, kind, hash, text };
      });
    mkdirSync(root, { recursive: true });
    if (readdirSync(root).length > 0) throw new Error(`${root} is not empty.`);

    let texts = 0;
    let folders = 0;
    const attachments: Attachment[] = [];
    const notWritten: NotWritten[] = [];
    for (const { path, file, kind, hash, text } of rows) {
      if (platform === "win32" && WINDOWS_CANNOT_HOLD.test(path)) {
        notWritten.push({ file, why: "Windows cannot hold this name." });
      } else if (kind === "directory") {
        mkdirSync(file, { recursive: true });
        folders += 1;
      } else if (typeof text === "string") {
        const failed = writeNew(file, text);
        if (failed === undefined) texts += 1;
        else notWritten.push(failed);
      } else {
        attachments.push({ hash: String(hash), file });
      }
    }
    return { texts, folders, attachments, notWritten };
  } finally {
    db.close();
  }
};
