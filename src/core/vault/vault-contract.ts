import { describe, expect, test } from "vitest";
import { match, panic } from "../../lib/result/index.ts";
import { parseNotePath, type NotePath } from "./note-path.ts";
import type { Vault, VaultEntry } from "./vault.ts";

/** What a vault holds before a contract test: its folder name, files and empty folders. */
export type VaultSeed = {
  readonly name: string;
  /** Text by path; adapters store it as UTF-8. */
  readonly files: Readonly<Record<string, string>>;
  /** Folders that exist even with nothing inside. */
  readonly folders?: readonly string[];
};

/** A path for tests, which must be valid. */
export const notePath = (raw: string): NotePath =>
  match(parseNotePath(raw), {
    Ok: ({ value }) => value,
    Err: () => panic(`bad path in a contract test: ${raw}`),
  });

/** Every entry, one line each, in path order: what the contract cares about, not the order. */
const flatten = (entries: readonly VaultEntry[]): string[] =>
  entries
    .flatMap((entry) => [
      `${entry.kind} ${entry.path} ${entry.name}`,
      ...(entry.kind === "folder" ? flatten(entry.children) : []),
    ])
    .toSorted();

const unwrap = <T>(result: { _tag: "Ok"; value: T } | { _tag: "Err"; error: unknown }): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);

/**
 * The behaviour every vault adapter shares. Each adapter's test file calls
 * this with a way to make a vault holding `seed`, so the in-memory vault
 * and the real ones are held to the same rules.
 */
export const describeVaultContract = (open: (seed: VaultSeed) => Promise<Vault>): void => {
  describe("a vault adapter", () => {
    test("is named after its folder", async () => {
      const vault = await open({ name: "我的筆記", files: {} });
      expect(vault.name).toBe("我的筆記");
    });

    test("lists every folder and file, nested, with its name and path", async () => {
      const vault = await open({
        name: "v",
        files: {
          "README.md": "",
          "日記/2026-12-10.md": "",
          "專案/Kushi/設計.md": "",
          "專案/cover.png": "",
        },
      });
      expect(flatten(unwrap(await vault.listTree()))).toEqual(
        [
          "file README.md README.md",
          "folder 日記 日記",
          "file 日記/2026-12-10.md 2026-12-10.md",
          "folder 專案 專案",
          "folder 專案/Kushi Kushi",
          "file 專案/Kushi/設計.md 設計.md",
          "file 專案/cover.png cover.png",
        ].toSorted(),
      );
    });

    test("reports entries whose names start with a dot as they are", async () => {
      const vault = await open({
        name: "v",
        files: { ".obsidian/app.json": "{}", ".hidden.md": "" },
      });
      expect(flatten(unwrap(await vault.listTree()))).toEqual(
        [
          "file .hidden.md .hidden.md",
          "folder .obsidian .obsidian",
          "file .obsidian/app.json app.json",
        ].toSorted(),
      );
    });

    test("lists folders with nothing inside", async () => {
      const vault = await open({ name: "v", files: {}, folders: ["空的", "外/裡"] });
      expect(flatten(unwrap(await vault.listTree()))).toEqual(
        ["folder 空的 空的", "folder 外 外", "folder 外/裡 裡"].toSorted(),
      );
    });

    test.each([
      ["CRLF line ends", "第一行\r\n第二行\r\n"],
      ["trailing spaces", "行尾空白   \n\t\n"],
      ["no final newline", "# 標題\n最後一行"],
      ["a byte order mark", "﻿# 有 BOM 的筆記\n"],
      ["mixed scripts and emoji", "中文 English 日本語 👩‍👩‍👧 🇹🇼\n"],
      ["nothing", ""],
    ])("reads a note with %s exactly as it is", async (_, text) => {
      const vault = await open({ name: "v", files: { "日記/a.md": text } });
      expect(unwrap(await vault.readNote(notePath("日記/a.md"))).text).toBe(text);
    });

    test("gives the size in bytes, and the same version when nothing changed", async () => {
      const vault = await open({ name: "v", files: { "a.md": "中文ab" } });
      const first = unwrap(await vault.readNote(notePath("a.md")));
      expect(first.version.size).toBe(8);
      const again = unwrap(await vault.readNote(notePath("a.md")));
      expect(again.version).toEqual(first.version);
    });

    test.each([
      ["a file that is not there", "missing.md"],
      ["a file in a folder that is not there", "nowhere/a.md"],
      ["a folder", "日記"],
    ])("reading %s fails with FileNotFound", async (_, raw) => {
      const vault = await open({ name: "v", files: { "日記/a.md": "" } });
      const result = await vault.readNote(notePath(raw));
      expect(result._tag === "Err" && result.error).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: raw }),
      );
    });
  });
};
