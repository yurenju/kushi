import { describe, expect, test } from "vitest";
import { childPath, type NotePath } from "../vault/index.ts";
import {
  createLinkSearch,
  filesAfterMoves,
  hasNoteNamed,
  resolveLink,
  vaultFilesOf,
  withTitles,
} from "./index.ts";
import { treeOf } from "./testing.ts";

const path = (raw: string): NotePath => childPath(undefined, raw);

describe("the files of a vault after moves", () => {
  test("hold each moved file at its new path and every other file where it was", () => {
    const before = vaultFilesOf(treeOf(["想法.md", "日記/散步.md", "附件/a.png"]));
    const after = filesAfterMoves(
      before,
      new Map([
        [path("想法.md"), path("日記/靈感.md")],
        [path("附件/a.png"), path("b.png")],
      ]),
    );
    expect(after.targets.map((target) => target.path).toSorted()).toEqual(
      ["b.png", "日記/散步.md", "日記/靈感.md"].toSorted(),
    );
    expect(resolveLink(after, path("x.md"), "靈感")).toBe("日記/靈感.md");
    expect(resolveLink(after, path("x.md"), "想法")).toBeUndefined();
    expect(after.targets.find((target) => target.path === "日記/靈感.md")?.names[0]?.text).toBe(
      "靈感",
    );
  });

  test("are the same files when nothing moves", () => {
    const before = vaultFilesOf(treeOf(["想法.md", "日記/散步.md"]));
    expect(filesAfterMoves(before, new Map()).targets).toEqual(before.targets);
  });
});

describe("whether a note has the name typed", () => {
  const files = vaultFilesOf(treeOf(["會議記錄 12-10.md", "日記/Today.md", "ＡＢＣ.md", "圖.png"]));

  test("only a note named exactly so has it", () => {
    expect(hasNoteNamed(files, "會議記錄 12-10")).toBe(true);
    expect(hasNoteNamed(files, "會議")).toBe(false);
    expect(hasNoteNamed(files, "")).toBe(false);
  });

  test("punctuation and spaces count, though a search does not match them", () => {
    expect(hasNoteNamed(files, "會議記錄1210")).toBe(false);
    expect(hasNoteNamed(files, "會議記錄 1210")).toBe(false);
  });

  test("letters in another case or width are the same name", () => {
    expect(hasNoteNamed(files, "today")).toBe(true);
    expect(hasNoteNamed(files, "abc")).toBe(true);
  });

  test("files other than notes do not count", () => {
    expect(hasNoteNamed(files, "圖")).toBe(false);
    expect(hasNoteNamed(files, "圖.png")).toBe(false);
  });

  test("a name with `/` is a path from the top", () => {
    expect(hasNoteNamed(files, "日記/today")).toBe(true);
    expect(hasNoteNamed(files, "工作/today")).toBe(false);
  });

  test("spaces around it and `.md` typed after it do not count", () => {
    expect(hasNoteNamed(files, " Today ")).toBe(true);
    expect(hasNoteNamed(files, "Today.md")).toBe(true);
  });
});

describe("the files with the titles of the tasks whose main notes some are", () => {
  const main = path("專案/陽台種菜/README.md");
  const listed = vaultFilesOf(
    treeOf(["a.md", "專案/陽台種菜/README.md", "別處/README.md", "z.md"]),
  );
  const files = withTitles(listed, { tasks: new Map([[main, "把陽台變成菜園"]]) });
  const found = (query: string) =>
    createLinkSearch(files)
      .search(query)
      .map(({ target, name, nameMatches }) => [target.path, name.text, nameMatches]);

  test("find a main note by its task's title", () => {
    expect(found("菜園")).toEqual([[main, "把陽台變成菜園", [{ from: 5, to: 7 }]]]);
  });

  test("find it by README too, shown by the title all the same, nothing in it marked", () => {
    expect(found("readme")).toEqual([
      [main, "把陽台變成菜園", []],
      ["別處/README.md", "README", [{ from: 0, to: 6 }]],
    ]);
  });

  test("find it by its folder, and by its title and folder together", () => {
    expect(found("專案")).toEqual([[main, "把陽台變成菜園", []]]);
    expect(found("專案 菜園")).toEqual([[main, "把陽台變成菜園", [{ from: 5, to: 7 }]]]);
  });

  test("list it where its title comes among the names", () => {
    const names = withTitles(listed, { tasks: new Map([[main, "b"]]) }).targets.map(
      ({ names: [first] }) => first?.text,
    );
    expect(names).toEqual(["a", "b", "README", "z"]);
  });

  test("resolve links as before: a title is no name of a file", () => {
    expect(resolveLink(files, path("a.md"), "把陽台變成菜園")).toBeUndefined();
    expect(resolveLink(files, path("a.md"), "專案/陽台種菜/README")).toBe(main);
  });

  test("a note can be made with a title's name: no file has it", () => {
    expect(hasNoteNamed(files, "把陽台變成菜園")).toBe(false);
    expect(hasNoteNamed(files, "README")).toBe(true);
  });

  test("are the very same files when no main note is among them", () => {
    expect(withTitles(listed, { tasks: new Map(), notes: new Map() })).toBe(listed);
    expect(withTitles(listed, { tasks: new Map([[path("不在.md"), "不在"]]) })).toBe(listed);
  });
});

describe("the files with the titles notes have of their own", () => {
  const october = path("投稿/十月/content.md");
  const listed = vaultFilesOf(
    treeOf(["a.md", "投稿/十月/content.md", "投稿/九月/content.md", "z.md"]),
  );
  const files = withTitles(listed, { notes: new Map([[october, "看不懂的漫畫"]]) });
  const found = (query: string) =>
    createLinkSearch(files)
      .search(query)
      .map(({ target, name, nameMatches, folderMatches, fileName }) => [
        target.path,
        name.text,
        nameMatches,
        folderMatches,
        fileName,
      ]);

  test("find a note by its title, its file name told beside it", () => {
    expect(found("漫畫")).toEqual([
      [october, "看不懂的漫畫", [{ from: 4, to: 6 }], [], { text: "content", matches: [] }],
    ]);
  });

  test("find it by its file name, marked where that is told, and by the two together", () => {
    const inFile = { text: "content", matches: [{ from: 0, to: 4 }] };
    expect(found("cont")).toEqual([
      [october, "看不懂的漫畫", [], [], inFile],
      ["投稿/九月/content.md", "content", [{ from: 0, to: 4 }], [], undefined],
    ]);
    expect(found("cont 漫畫")).toEqual([
      [october, "看不懂的漫畫", [{ from: 4, to: 6 }], [], inFile],
    ]);
  });

  test("a title that is the file name but for case or width has none told beside it", () => {
    const same = withTitles(listed, { notes: new Map([[october, "Ｃontent"]]) });
    const [first] = createLinkSearch(same).search("十月");
    expect(first?.name.text).toBe("Ｃontent");
    expect(first?.fileName).toBeUndefined();
  });

  test("a main note goes by its task's title whatever it says itself", () => {
    const both = withTitles(listed, {
      tasks: new Map([[october, "寫十月號"]]),
      notes: new Map([[october, "看不懂的漫畫"]]),
    });
    const target = both.targets.find((each) => each.path === october);
    expect(target?.names.map(({ text }) => text)).toEqual(["寫十月號", "content"]);
  });

  test("a note can be made with a title's name", () => {
    expect(hasNoteNamed(files, "看不懂的漫畫")).toBe(false);
  });
});
