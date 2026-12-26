import { describe, expect, test } from "vitest";
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import { vaultFilesOfPaths } from "../links/index.ts";
import { notePath } from "../vault/vault-contract.ts";
import { canvasTextAfterMove, movedToBy, movedToElsewhere, namesUnreadably } from "./index.ts";

const moving = (files: readonly string[], moves: Readonly<Record<string, string>>) => ({
  before: vaultFilesOfPaths(files.map(notePath)),
  moves: new Map(Object.entries(moves).map(([from, to]) => [notePath(from), notePath(to)])),
});

/** What a move makes of a canvas's text, `[[日記/一]]` on a text card being the only link there is. */
const canvasAfterMove = (text: string, move: ReturnType<typeof moving>) =>
  canvasTextAfterMove(text, {
    fileTo: movedToBy(move),
    linksIn: (written) =>
      Array.from(written.matchAll(/(?<=\[\[)日記\/一(?=\]\])/g), ({ index }) => ({
        from: index,
        to: index + 4,
        text: '舊/"一"',
      })),
  });

const place = '"x":0,"y":0,"width":1,"height":1';

describe("the files a canvas names, when they move", () => {
  test("a card's file, a group's image and a text card's links follow, and every other byte stays", () => {
    const text = `\uFEFF{ "nodes" : [
      {"type":"file", "file":"日記\\/一.md", "subpath":"#日記/一.md", ${place}, "id":"a", "file2":"日記/一.md"},\r
      {"id":"g","type":"group","label":"日記/一.md","background":"附件/a.png",${place}},
      {"id":"far","type":"file","file":"日記/一.md"},
      {"id":"a","type":"file","file":"日記/一.md",${place}},
      {"id":"t","type":"text","text":"\\u65e5\\n\\"[[日記\\/一]] [[\\u65E5\u8a18/一]]\\/日記/一.md",${place}},
      {"id":"u","type":"text","text":"日記/一.md","file":"日記/一.md",${place}}, null
    ],"edges":[{"file":"日記/一.md"}]}  \n`;
    const files = ["日記/一.md", "附件/a.png", "日記/二.md"];
    const moves = { "日記/一.md": "舊/一.md", "附件/a.png": "圖/b.png" };
    expect(canvasAfterMove(text, moving(files, moves))).toBe(
      text
        .replace('"日記\\/一.md"', '"舊/一.md"')
        .replace('"附件/a.png"', '"圖/b.png"')
        .replace("[[日記\\/一]] [[\\u65E5\u8a18/一]]", '[[舊/\\"一\\"]] [[舊/\\"一\\"]]')
        .replace('"far","type":"file","file":"日記/一.md"', '"far","type":"file","file":"舊/一.md"')
        .replace('"a","type":"file","file":"日記/一.md"', '"a","type":"file","file":"舊/一.md"'),
    );
  });

  test.each([
    [
      "only the whole path is meant, not a name or the start of one",
      ["想法.md", "a/想法.md"],
      { "a/想法.md": "b/想法.md" },
      "想法.md",
      "想法.md",
    ],
    [
      "a path spelled in another case is the file it shows",
      ["Notes/A.md"],
      { "Notes/A.md": "B.md" },
      "notes/a.md",
      "B.md",
    ],
    [
      "of two that differ in case, the one written is meant",
      ["A.md", "a.md"],
      { "A.md": "B.md" },
      "a.md",
      "a.md",
    ],
    ["a path to no file stays", ["b.md"], { "b.md": "c.md" }, "沒有.md", "沒有.md"],
  ])("%s", (_, files, moves, named, then) => {
    const text = (file: string) => `{"nodes":[{"id":"a","type":"file","file":"${file}",${place}}]}`;
    expect(canvasAfterMove(text(named), moving(files, moves))).toBe(text(then));
  });

  test("what is no canvas stays as it is, known to name a file that moves by its path", () => {
    const broken = '{"nodes":[{"file":"想法.md"';
    expect(canvasAfterMove(broken, moving(["想法.md"], { "想法.md": "b.md" }))).toBe(broken);
    expect(namesUnreadably(broken, moving(["想法.md"], { "想法.md": "b.md" }))).toBe(true);
    expect(namesUnreadably(broken, moving(["c.md"], { "c.md": "b.md" }))).toBe(false);
    const empty = '{"metadata":"想法.md"}';
    expect(namesUnreadably(empty, moving(["想法.md"], { "想法.md": "b.md" }))).toBe(false);
  });

  const bytes = (text: string) => new Uint8Array([...encodeUtf8(text), 0xe9, 0xff]);

  test.each([
    ["with its slashes escaped", String.raw`{"file":"日記\/Ideas é.md",}`],
    ["as escapes", String.raw`{"file":"\u65e5\u8A18\/Id\u0065as \u00e9.md",}`],
    ["after an escaped backslash", String.raw`{"text":"\\u65e5","file":"日記/Ideas é.md",}`],
    ["in another case", `{"file":"日記/IDEAS É.MD",}`],
    ["decomposed", `{"file":"日記/Ideas e\u0301.md",}`],
  ])("one that cannot be read is known to name a file %s", (_, text) => {
    const files = ["日記/Ideas é.md", "日記/b.md", "c.md"];
    const alone = moving(files, { "日記/Ideas é.md": "b.md" });
    const folder = moving(files, { "日記/Ideas é.md": "舊/a.md", "日記/b.md": "舊/b.md" });
    const other = moving(files, { "c.md": "d.md" });
    for (const content of [text, bytes(text)]) {
      expect(namesUnreadably(content, alone)).toBe(true);
      expect(namesUnreadably(content, folder)).toBe(true);
      expect(namesUnreadably(content, other)).toBe(false);
    }
  });

  test("files moving from more than one folder are each looked for", () => {
    const files = ["a.md", "日記/b.md", "c.md"];
    const two = moving(files, { "a.md": "x.md", "日記/b.md": "b.md" });
    expect(namesUnreadably('{"file":"日記/b.md",}', two)).toBe(true);
    expect(namesUnreadably('{"file":"c.md",}', two)).toBe(false);
  });
});

test("a move made elsewhere, of a file or of a folder, takes along what it holds, spelled in another case too", () => {
  const files = vaultFilesOfPaths(["Notes/A.md", "Notes/深/b.md", "NotesB.md"].map(notePath));
  const folder = movedToElsewhere(notePath("Notes"), notePath("舊"), files);
  expect(folder("Notes/A.md")).toBe("舊/A.md");
  expect(folder("notes/深/b.md")).toBe("舊/深/b.md");
  expect(folder("NotesB.md")).toBeUndefined();
  const file = movedToElsewhere(notePath("Notes/A.md"), notePath("C.md"), files);
  expect(file("notes/a.md")).toBe("C.md");
  expect(file("Notes/深/b.md")).toBeUndefined();
  // Listed since, or not yet.
  expect(movedToElsewhere(notePath("茶.md"), notePath("C.md"), undefined)("茶.md")).toBe("C.md");
  const both = vaultFilesOfPaths(["A.md", "a.md"].map(notePath));
  expect(movedToElsewhere(notePath("A.md"), notePath("C.md"), both)("a.md")).toBeUndefined();
});
