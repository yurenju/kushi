import { describe, expect, test } from "vitest";
import { createMemoryVault } from "../vault/memory-vault.ts";
import { notePath } from "../vault/vault-contract.ts";
import type { NotePath } from "../vault/note-path.ts";
import type { MemoryVault } from "../vault/memory-vault.ts";
import { panic } from "../../lib/result/index.ts";
import { decideSave, openForEditing, saveNote, type SavedNote } from "./note-save.ts";

const open = async (vault: MemoryVault, path: NotePath): Promise<SavedNote> => {
  const read = await vault.readNote(path);
  return read._tag === "Ok" ? openForEditing(path, read.value).saved : panic("cannot read");
};

describe("opening a note for editing", () => {
  test("gives the editor the text without a BOM", () => {
    const opened = openForEditing(notePath("a.md"), {
      text: "﻿# 標題\n",
      version: { modifiedAt: 1, size: 12 },
    });
    expect(opened.text).toBe("# 標題\n");
  });
});

describe("the save decision", () => {
  const saved: SavedNote = {
    path: notePath("a.md"),
    bom: false,
    text: "一\r\n二",
    version: { modifiedAt: 1, size: 8 },
  };

  test("writes nothing when the text is what the file holds", () => {
    expect(decideSave(saved, "一\r\n二")).toEqual({ _tag: "Unchanged" });
  });

  test("writes the editor's text when it differs", () => {
    expect(decideSave(saved, "一\r\n二三")).toEqual({ _tag: "Write", text: "一\r\n二三" });
  });

  test("puts the BOM back in front when the file had one", () => {
    expect(decideSave({ ...saved, bom: true }, "改過")).toEqual({
      _tag: "Write",
      text: "﻿改過",
    });
  });
});

describe("saving a note", () => {
  test("writes the new text, and what the file now holds becomes the saved note", async () => {
    const vault = createMemoryVault({ name: "v", files: { "a.md": "一\n" } });
    const saved = await open(vault, notePath("a.md"));
    const result = await saveNote(vault, saved, "一\n二\n");
    expect(vault.textOf("a.md")).toBe("一\n二\n");
    expect(result).toEqual({
      _tag: "Ok",
      value: { ...saved, text: "一\n二\n", version: vault.versionOf("a.md") },
    });
  });

  test("keeps the BOM of a file that had one", async () => {
    const vault = createMemoryVault({ name: "v", files: { "a.md": "﻿一\n" } });
    const saved = await open(vault, notePath("a.md"));
    await saveNote(vault, saved, "一\n二\n");
    expect(vault.textOf("a.md")).toBe("﻿一\n二\n");
  });

  test("leaves the file alone when nothing changed", async () => {
    const vault = createMemoryVault({ name: "v", files: { "a.md": "一\n" } });
    const before = vault.versionOf("a.md");
    const saved = await open(vault, notePath("a.md"));
    const result = await saveNote(vault, saved, "一\n");
    expect(result).toEqual({ _tag: "Ok", value: saved });
    expect(vault.versionOf("a.md")).toEqual(before);
  });

  test("fails with ChangedOutside, writing nothing, when the file changed outside Kushi", async () => {
    const vault = createMemoryVault({ name: "v", files: { "a.md": "一\n" } });
    const saved = await open(vault, notePath("a.md"));
    vault.changeOutside("a.md", "Obsidian 改的\n");
    const result = await saveNote(vault, saved, "Kushi 改的\n");
    expect(result._tag === "Err" && result.error._tag).toBe("ChangedOutside");
    expect(vault.textOf("a.md")).toBe("Obsidian 改的\n");
  });
});
