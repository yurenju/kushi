import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { childPath, type VaultEntry, visibleTree } from "./index.ts";

const file = (path: string): VaultEntry => ({
  kind: "file",
  name: path.split("/").at(-1) ?? path,
  path: childPath(undefined, path),
});
const folder = (path: string, children: readonly VaultEntry[]): VaultEntry => ({
  kind: "folder",
  name: path.split("/").at(-1) ?? path,
  path: childPath(undefined, path),
  children,
});

const names = (entries: readonly VaultEntry[]): string[] => entries.map((entry) => entry.name);

describe("the file tree as shown", () => {
  test("hides entries whose names start with a dot, at every level", () => {
    const tree = visibleTree([
      folder(".obsidian", [file(".obsidian/app.json")]),
      file(".DS_Store"),
      folder("日記", [file("日記/.hidden.md"), file("日記/2026-12-10.md")]),
      file("README.md"),
    ]);
    expect(names(tree)).toEqual(["日記", "README.md"]);
    const diary = tree[0];
    expect(diary?.kind === "folder" && names(diary.children)).toEqual(["2026-12-10.md"]);
  });

  test("puts folders before files", () => {
    const tree = visibleTree([file("a.md"), folder("z", []), file("b.png"), folder("m", [])]);
    expect(names(tree)).toEqual(["m", "z", "a.md", "b.png"]);
  });

  test("orders numbers inside names by their value", () => {
    const tree = visibleTree([file("10.md"), file("2.md"), file("1.md"), file("2026-12-9.md")]);
    expect(names(tree)).toEqual(["1.md", "2.md", "10.md", "2026-12-9.md"]);
  });

  test("sorts the children of nested folders too", () => {
    const tree = visibleTree([
      folder("專案", [file("專案/b.md"), folder("專案/子", []), file("專案/a.md")]),
    ]);
    const project = tree[0];
    expect(project?.kind === "folder" && names(project.children)).toEqual(["子", "a.md", "b.md"]);
  });

  test("keeps folders that hold no notes", () => {
    expect(names(visibleTree([folder("空的", [])]))).toEqual(["空的"]);
  });
});

const nameArb = fc.oneof(
  fc.constantFrom(".obsidian", ".git", ".kushi", ".a.md", "日記", "README.md", "2.md", "10.md"),
  fc
    .string({ minLength: 1, maxLength: 6 })
    .filter((name) => !/[/\\]/.test(name) && name !== "." && name !== ".."),
);

const treeArb: fc.Arbitrary<readonly VaultEntry[]> = fc.letrec<{
  entries: readonly VaultEntry[];
  entry: VaultEntry;
}>((tie) => ({
  entries: fc.array(tie("entry"), { maxLength: 5 }),
  entry: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    nameArb.map((name): VaultEntry => ({ kind: "file", name, path: childPath(undefined, name) })),
    fc
      .record({ name: nameArb, children: tie("entries") })
      .map(({ name, children }): VaultEntry => ({
        kind: "folder",
        name,
        path: childPath(undefined, name),
        children,
      })),
  ),
})).entries;

const everyLevel = (entries: readonly VaultEntry[]): (readonly VaultEntry[])[] => [
  entries,
  ...entries.flatMap((entry) => (entry.kind === "folder" ? everyLevel(entry.children) : [])),
];

describe("the file tree as shown, for any tree", () => {
  test("never holds an entry whose name starts with a dot", () => {
    fc.assert(
      fc.property(treeArb, (tree) => {
        for (const level of everyLevel(visibleTree(tree))) {
          expect(level.filter((entry) => entry.name.startsWith("."))).toEqual([]);
        }
      }),
    );
  });

  test("lists every folder before every file, at every level", () => {
    fc.assert(
      fc.property(treeArb, (tree) => {
        for (const level of everyLevel(visibleTree(tree))) {
          const firstFile = level.findIndex((entry) => entry.kind === "file");
          if (firstFile === -1) continue;
          expect(level.slice(firstFile).some((entry) => entry.kind === "folder")).toBe(false);
        }
      }),
    );
  });

  test("drops nothing but the dot entries", () => {
    fc.assert(
      fc.property(treeArb, (tree) => {
        const shown = visibleTree(tree);
        expect(shown).toHaveLength(tree.filter((entry) => !entry.name.startsWith(".")).length);
      }),
    );
  });
});
