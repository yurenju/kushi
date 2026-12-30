import { expect, it, test } from "vitest";
import { MAX_REMOVED, removalOf } from "./removal.ts";

const FOLDER = "posts/2026/2026-12-30_walk";
const TO = `${FOLDER}/content.md`;
const CAT = `${FOLDER}/assets/cat.png`;
const JA = `${FOLDER}/content.ja.md`;
const NOTES = `${FOLDER}/drafts/notes.txt`;

type Of = Parameters<typeof removalOf>[0];
const removal = (paths: readonly string[], of: Partial<Of> = {}) =>
  removalOf({
    to: TO,
    paths,
    state: "a-tree",
    article: { files: [TO, CAT].map((path) => ({ path, blob: "a" })), day: "2026-12-30" },
    ofOthers: [],
    ...of,
  });
const asked = (others: readonly string[], known = true) => ({
  _tag: "Removal",
  about: { folder: FOLDER, others, known, state: "a-tree" },
});

it("is of the whole folder, and tells of the files Kushi did not put there", () => {
  expect(removal([TO, CAT])).toMatchObject(asked([]));
  expect(removal([TO, CAT, JA, NOTES])).toEqual({
    _tag: "Removal",
    about: { folder: FOLDER, count: 4, others: [JA, NOTES], known: true, state: "a-tree" },
  });
});

it("with no record of what was sent, tells of every file", () => {
  expect(removal([TO, CAT, JA], { article: {} })).toMatchObject(asked([TO, CAT, JA], false));
});

it("of a folder that is not there is of nothing", () => {
  expect(removal([], { state: "" })).toMatchObject({ about: { count: 0, state: "" } });
});

it("is not one where a file of another article Kushi knows of is", () => {
  const other = `${FOLDER}/more/other.md`;
  expect(removal([TO, other], { ofOthers: [other] })).toEqual({
    _tag: "OtherArticles",
    paths: [other],
  });
  // Known of, and gone from there since.
  expect(removal([TO], { ofOthers: [other] })).toMatchObject(asked([]));
});

test.each<[string, string, readonly string[], readonly string[]]>([
  [
    "the site's own folder",
    "src/content.md",
    ["src/content.md", "src/posts/a/content.md", "src/app.ts"],
    ["src/posts/a/content.md"],
  ],
  ["a folder with folders", "src/walk.md", ["src/walk.md", "src/app/a.ts"], ["src/app/a.ts"]],
  [
    "a folder of articles",
    "posts/walk.md",
    ["posts/walk.md", "posts/walk.ja.md", "posts/stroll.md", "posts/a.png"],
    ["posts/stroll.md"],
  ],
])("is not of %s, which only a note says is an article's", (_, to, paths, others) => {
  expect(removal(paths, { to, article: {} })).toEqual({ _tag: "OtherArticles", paths: others });
});

it("is never of a folder with another article's file by name, whoever made it", () => {
  const inside = `${FOLDER}/part-2/content.md`;
  expect(removal([TO, inside])).toEqual({ _tag: "OtherArticles", paths: [inside] });
});

it("is of no more files than can be looked through", () => {
  const many = Array.from({ length: MAX_REMOVED }, (_, index) => `${FOLDER}/assets/${index}.png`);
  expect(removal([TO, ...many])).toEqual({ _tag: "TooManyFiles" });
});
