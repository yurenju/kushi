import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, test } from "vitest";
import { writeAttachment, writeVaultFiles } from "./vault-files.ts";

let at = "";

beforeEach(() => {
  at = mkdtempSync(join(tmpdir(), "kushi-vault-files-"));
});

/** A vault's database with `rows`: the columns of the server's table that matter here. */
const databaseWith = (
  rows: readonly (readonly [
    path: string,
    kind: string,
    hash: string | null,
    text: string | null,
  ])[],
): string => {
  const file = join(at, "vault.sqlite");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE files (path TEXT PRIMARY KEY, kind TEXT, hash TEXT, text TEXT)");
  const insert = db.prepare("INSERT INTO files (path, kind, hash, text) VALUES (?, ?, ?, ?)");
  for (const row of rows) insert.run(...row);
  db.close();
  return file;
};

describe("the files of a vault's database", () => {
  test("are written where they were, and the attachments told", () => {
    const database = databaseWith([
      ["日記", "directory", null, null],
      ["日記/今天.md", "file", "h1", "# 今天\n"],
      ["空的", "directory", null, null],
      ["附件/圖.png", "file", "h2", null],
      ["空白.md", "file", "h3", ""],
    ]);
    const folder = join(at, "out");

    expect(writeVaultFiles(database, folder)).toEqual({
      texts: 2,
      folders: 2,
      attachments: [{ hash: "h2", file: join(folder, "附件", "圖.png") }],
      notWritten: [],
    });
    expect(readFileSync(join(folder, "日記", "今天.md"), "utf8")).toBe("# 今天\n");
    expect(readFileSync(join(folder, "空白.md"), "utf8")).toBe("");
    expect(existsSync(join(folder, "空的"))).toBe(true);
  });

  test("never go over files that are there", () => {
    const database = databaseWith([["a.md", "file", "h", "from the server"]]);
    writeFileSync(join(at, "mine.md"), "mine");

    expect(() => writeVaultFiles(database, at)).toThrow("is not empty");
  });

  test("never go outside the folder", () => {
    const database = databaseWith([["../a.md", "file", "h", "x"]]);

    expect(() => writeVaultFiles(database, join(at, "out"))).toThrow("is not in a vault");
    expect(existsSync(join(at, "out"))).toBe(false);
  });

  test("two paths that are one file on this disk are not both counted", () => {
    // What Note.md and note.md are on macOS and Windows.
    const database = databaseWith([
      ["./a.md", "file", "h1", "first"],
      ["a.md", "file", "h2", "second"],
    ]);
    const folder = join(at, "out");

    const { texts, notWritten } = writeVaultFiles(database, folder);

    expect(texts).toBe(1);
    expect(notWritten.map(({ file }) => file)).toEqual([join(folder, "a.md")]);
    expect(readFileSync(join(folder, "a.md"), "utf8")).toBe("first");
  });

  test("a name Windows cannot hold is told there, and the rest is written", () => {
    const database = databaseWith([
      ["a:b.md", "file", "h1", "x"],
      ["c.md", "file", "h2", "y"],
    ]);
    const folder = join(at, "out");

    const { texts, notWritten } = writeVaultFiles(database, folder, "win32");

    expect(texts).toBe(1);
    expect(notWritten).toHaveLength(1);
    expect(existsSync(join(folder, "a"))).toBe(false);
  });

  test("an attachment is written only when it is what its hash says", () => {
    const content = Buffer.from("an image");
    const hash = createHash("sha256").update(content).digest("hex");
    const file = join(at, "附件", "圖.png");

    expect(writeAttachment({ hash, file }, Buffer.from("half"))?.file).toBe(file);
    expect(existsSync(file)).toBe(false);
    expect(writeAttachment({ hash, file }, content)).toBeUndefined();
    expect(readFileSync(file)).toEqual(content);
  });
});
