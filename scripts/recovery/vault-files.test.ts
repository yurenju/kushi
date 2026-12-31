import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, test } from "vitest";
import { writeVaultFiles } from "./vault-files.ts";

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

    expect(() => writeVaultFiles(database, join(at, "out"))).toThrow("is not inside a vault");
    expect(existsSync(join(at, "a.md"))).toBe(false);
  });
});
