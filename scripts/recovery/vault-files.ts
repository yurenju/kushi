// Writes the files of a vault out of its database, as a Kushi server keeps it
// (apps/server/src/vault/migrations.ts) and Cloudflare exports it: how a
// vault whose data is broken gets out (docs/security.md, 救回資料).
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** An attachment: its content is in R2, under its hash, and goes to `file`. */
export type Attachment = { readonly hash: string; readonly file: string };

export type WrittenFiles = {
  /** How many files were written with the text the database has. */
  readonly texts: number;
  readonly folders: number;
  readonly attachments: readonly Attachment[];
};

/**
 * Writes the notes, canvases, tasks and folders of the vault in `database`
 * into `folder`, which must be empty or not there yet. Gives the attachments,
 * which the database has no content of.
 */
export const writeVaultFiles = (database: string, folder: string): WrittenFiles => {
  const root = resolve(folder);
  mkdirSync(root, { recursive: true });
  if (readdirSync(root).length > 0) throw new Error(`${root} is not empty.`);
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    let texts = 0;
    let folders = 0;
    const attachments: Attachment[] = [];
    for (const row of db.prepare("SELECT path, kind, hash, text FROM files ORDER BY path").all()) {
      const { kind, hash, text } = row;
      const path = String(row["path"]);
      const file = resolve(root, path);
      if (!file.startsWith(root + sep)) throw new Error(`"${path}" is not inside a vault.`);
      if (kind === "directory") {
        mkdirSync(file, { recursive: true });
        folders += 1;
        continue;
      }
      mkdirSync(dirname(file), { recursive: true });
      if (typeof text === "string") {
        writeFileSync(file, text);
        texts += 1;
      } else {
        attachments.push({ hash: String(hash), file });
      }
    }
    return { texts, folders, attachments };
  } finally {
    db.close();
  }
};
