import { describe, expect, test } from "vitest";
import { childPath } from "../vault/index.ts";
import { linkTextOf, linkTextToComing, vaultFilesOf } from "./index.ts";
import { treeOf } from "./testing.ts";

/** The link text of each of `paths` in a vault holding `paths` and `others`. */
const linkTexts = (paths: readonly string[], others: readonly string[] = []): string[] => {
  const files = vaultFilesOf(treeOf([...paths, ...others]));
  return paths.map((path) => linkTextOf(files, childPath(undefined, path)));
};

// Obsidian's default "shortest path when possible": the name alone when no
// other file has it, otherwise the whole path from the vault's root
// (`MetadataCache.fileToLinktext` in obsidian.d.ts).
describe("link text", () => {
  test("a name no other file has is written alone", () => {
    expect(linkTexts(["日記/想法.md"], ["日記/散步.md", "想法.jpeg"])).toEqual(["想法"]);
  });

  test("a name two notes share is written with the note's whole path", () => {
    expect(linkTexts(["日記/想法.md", "工作/想法.md"])).toEqual(["日記/想法", "工作/想法"]);
  });

  test("three or more files sharing a name are each written with their whole path", () => {
    expect(linkTexts(["想法.md", "日記/想法.md", "日記/2026/想法.md"])).toEqual([
      "想法",
      "日記/想法",
      "日記/2026/想法",
    ]);
  });

  test("other files keep their extension, with their path when the name is shared", () => {
    expect(linkTexts(["aaa.jpeg", "附件/aaa.jpeg", "附件/bbb.png"])).toEqual([
      "aaa.jpeg",
      "附件/aaa.jpeg",
      "bbb.png",
    ]);
  });

  test("names differing only in case are the same name", () => {
    expect(linkTexts(["Kushi.md", "專案/kushi.md"])).toEqual(["Kushi", "專案/kushi"]);
  });

  // Every folder may have one, a main note (主筆記): its name alone would soon mean another.
  test("a README in a folder is written with its whole path, even while it is the only one", () => {
    expect(linkTexts(["專案/陽台種菜/README.md"], ["想法.md"])).toEqual(["專案/陽台種菜/README"]);
    expect(linkTexts(["專案/readme.md"])).toEqual(["專案/readme"]);
    expect(linkTexts(["README.md"])).toEqual(["README"]);
  });
});

describe("link text to a file on its way into the vault", () => {
  const path = (written: string) => childPath(undefined, written);
  const coming = (written: string, others: readonly string[], listed: readonly string[]) =>
    linkTextToComing(vaultFilesOf(treeOf(listed)), others.map(path), path(written));

  test("is its name, listed by now or not", () => {
    expect(coming("a/assets/圖.png", [], ["a/筆記.md"])).toBe("圖.png");
    expect(coming("a/assets/圖.png", ["a/assets/圖.png"], ["a/assets/圖.png"])).toBe("圖.png");
  });

  test("is its whole path when a file has that name, in the vault or on its way too", () => {
    expect(coming("a/assets/圖.png", [], ["b/圖.PNG"])).toBe("a/assets/圖.png");
    expect(coming("a/assets/圖.png", [], ["a/assets/圖.png", "圖.png"])).toBe("a/assets/圖.png");
    expect(coming("a/assets/圖.png", ["b/assets/圖.png"], [])).toBe("a/assets/圖.png");
  });

  test("is its whole path while the vault's files are not known", () => {
    expect(linkTextToComing(undefined, [], path("a/assets/圖.png"))).toBe("a/assets/圖.png");
  });
});
