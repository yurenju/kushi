import { expect, it, test } from "vitest";
import { MAX_REMOVED, removalOf } from "./removal.ts";

const FOLDER = "posts/2026/2026-12-30_walk";
const TO = `${FOLDER}/content.md`;
const CAT = `${FOLDER}/assets/cat.png`;
const JA = `${FOLDER}/content.ja.md`;

type Of = Parameters<typeof removalOf>[0];
const removal = (paths: readonly string[], of: Partial<Of> = {}) =>
  removalOf({
    ...{ repo: "octo/blog", branch: "main", to: TO, paths, tree: "a-tree" },
    files: [TO, CAT].map((path) => ({ path, blob: "a" })),
    ofOthers: [],
    ...of,
  });
/** What the person is asked to agree to. */
const about = (paths: readonly string[], of: Partial<Of> = {}) => {
  const plan = removal(paths, of);
  return plan._tag === "Confirm" ? plan.about : expect.fail(plan._tag);
};

it("is of the whole folder once agreed to, and tells of the files Kushi did not put there", () => {
  expect(about([TO, CAT])).toMatchObject({ folder: FOLDER, count: 2, others: [], known: true });
  const all = [TO, CAT, JA, `${FOLDER}/cat.txt`];
  const { state, ...rest } = about(all);
  expect(rest).toEqual({ folder: FOLDER, count: 4, others: all.slice(2), known: true });
  expect(removal(all, { agreed: state })).toEqual({ _tag: "Removal", paths: all });
});

it("with no record of what was sent, tells of every file", () => {
  const all = [TO, CAT, JA];
  expect(about(all, { files: undefined })).toMatchObject({ others: all, known: false });
});

test.each<[string, Partial<Of>]>([
  ["another tree", { tree: "b-tree" }],
  ["another repo", { repo: "octo/other" }],
  ["another branch", { branch: "next" }],
])("agreed to for one, it is not for %s", (_, other) => {
  const { state: agreed } = about([TO, JA]);
  expect(removal([TO, JA], { agreed, ...other })._tag).toBe("Confirm");
  expect(removal([TO, JA], { agreed, repo: "Octo/Blog" })._tag).toBe("Removal");
});

test.each<[string, readonly string[]]>([
  ["not there", []],
  ["there without the article's own file", [CAT, `${FOLDER}/more/other.md`]],
])("of a folder that is %s is of nothing, once that is agreed to", (_, paths) => {
  const { state, ...rest } = about(paths);
  expect(rest).toEqual({ folder: FOLDER, count: 0, others: [], known: true });
  const nothing = { _tag: "Removal", paths: [] };
  expect(removal(paths, { agreed: state })).toEqual(nothing);
  // It went while the person was asked about all of it; but only that one.
  const { state: agreed } = about([TO, CAT]);
  expect(removal(paths, { agreed })).toEqual(nothing);
  expect(removal(paths, { agreed, branch: "next" })._tag).toBe("Confirm");
  expect(removal(paths, { agreed, to: "posts/b/content.md" })._tag).toBe("Confirm");
  // And back again, it is asked about.
  expect(removal([TO], { agreed: state })._tag).toBe("Confirm");
});

it("is not one where a file of another article Kushi knows of is", () => {
  expect(removal([TO, JA], { ofOthers: [JA] })).toEqual({ _tag: "OtherArticles", paths: [JA] });
  // Known of, and gone from there since.
  expect(about([TO], { ofOthers: [JA] })).toMatchObject({ count: 1 });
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
])("is not of %s, whoever made it", (_, to, paths, others) => {
  const files = [{ path: to, blob: "a" }];
  expect(removal(paths, { to, files })).toEqual({ _tag: "OtherArticles", paths: others });
});

it("is of no more files than can be looked through", () => {
  const many = Array.from({ length: MAX_REMOVED }, (_, index) => `${FOLDER}/assets/${index}.png`);
  expect(removal([TO, ...many])).toEqual({ _tag: "TooManyFiles" });
});
