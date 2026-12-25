import { describe, expect, test } from "vitest";
import type { Text } from "../../packages/core/src/lib/i18n/index.ts";
import { type Area, type Defined, findProblems, pageProblems } from "./rules.ts";

const changes = { one: "{count} change", other: "{count} changes" };
const english: Record<string, Defined> = {
  title: { about: "Heading of the page", en: "Settings" },
  missing: { about: "{folder} is a folder", en: "Can't find “{folder}”. <link>Choose one</link>." },
  unsent: { about: "How many changes wait", en: changes },
};
const areaOf = (messages: Record<string, Defined>, name = "settings"): Area => ({
  area: name,
  app: "web",
  file: `apps/web/src/app/${name}.messages.ts`,
  messages: new Map(Object.entries(messages)),
});

type Translation = { readonly from: Text; readonly text: unknown };
const japanese: Record<string, Translation> = {
  title: { from: "Settings", text: "設定" },
  missing: {
    from: "Can't find “{folder}”. <link>Choose one</link>.",
    text: "<link>選ぶ</link>：「{folder}」がありません。",
  },
  unsent: { from: changes, text: { other: "{count}件の変更" } },
};

/** What is wrong with these messages and their Japanese; the languages are English and it. */
const problemsOf = (
  translations: Record<string, unknown> = japanese,
  messages: Record<string, Defined> = english,
) =>
  findProblems({
    areas: [areaOf(messages)],
    languages: { en: "English", ja: "日本語" },
    files: new Map([
      ["en/guide.md", ""],
      ["ja/guide.md", ""],
      ["ja/web/settings.json", JSON.stringify(translations)],
    ]),
  });

const FILE = "packages/core/src/translations/ja/web/settings.json";

/** The one problem found: where it is, and what it says of it and of how to fix it. */
const onlyProblem = (problems: readonly string[]) => {
  expect(problems).toHaveLength(1);
  return problems[0];
};

test("complete translations have no problem", () => {
  expect(problemsOf()).toEqual([]);
});

describe("a translation is a problem when it", () => {
  test("is missing", () => {
    const { title: _title, ...rest } = japanese;
    const problem = onlyProblem(problemsOf(rest));
    expect(problem).toContain(`${FILE}: "title" (日本語): not translated`);
    expect(problem).toContain("ja/guide.md");
    expect(problem).toContain('"title": { "from": "Settings", "text": … }');
    expect(problem).toContain("Heading of the page");
  });

  test("is of no message", () => {
    const problem = onlyProblem(problemsOf({ ...japanese, titel: japanese["title"] }));
    expect(problem).toContain(`${FILE}: "titel"`);
    expect(problem).toContain("apps/web/src/app/settings.messages.ts has no such message. Remove");
  });

  test("is of an English that has changed, plural forms too", () => {
    const title = onlyProblem(
      problemsOf(japanese, { ...english, title: { about: "Heading", en: "Preferences" } }),
    );
    expect(title).toContain('"title" (日本語): the English has changed');
    expect(title).toContain('from: "Settings"');
    expect(title).toContain('now:  "Preferences"');
    expect(title).toContain('set "from"');
    const en = { one: "{count} edit", other: "{count} changes" };
    expect(
      onlyProblem(problemsOf(japanese, { ...english, unsent: { about: "How many", en } })),
    ).toContain('"unsent" (日本語): the English has changed');
  });

  test.each([
    ["lacks a variable", "<link>選ぶ</link>。", "{folder} is missing"],
    ["lacks an element", "「{folder}」がありません。", "<link> is missing"],
    ["has a variable of its own", "<link>{folder}</link>{name}", "English has no {name}"],
    ["leaves an element open", "<link>選ぶ：{folder}", "belongs to no variable or element"],
    ["has a brace too many", "<link>選ぶ</link>：{{folder}}", "belongs to no variable or element"],
  ])("%s", (_what, text, said) => {
    const from = japanese["missing"]?.from;
    const problems = problemsOf({ ...japanese, missing: { from, text } });
    expect(problems.join("\n")).toContain(`${FILE}: "missing" (日本語): `);
    expect(problems.join("\n")).toContain(said);
  });

  test.each([
    ["one text where English has forms", "{count}件", "English has plural forms"],
    ["a form its language has not", { one: "{count}", other: "{count}" }, "no plural form one"],
    ["forms without the number", { other: "変更" }, "{count} is missing"],
  ])("has %s", (_what, text, said) => {
    const problem = onlyProblem(problemsOf({ ...japanese, unsent: { from: changes, text } }));
    expect(problem).toContain(`"unsent" (日本語): `);
    expect(problem).toContain(said);
  });

  test("lacks a form its language has", () => {
    const problems = findProblems({
      areas: [areaOf({ unsent: { about: "How many", en: changes } })],
      languages: { en: "English", ru: "Русский" },
      files: new Map([
        ["en/guide.md", ""],
        ["ru/guide.md", ""],
        [
          "ru/web/settings.json",
          JSON.stringify({
            unsent: {
              from: changes,
              text: { one: "{count} a", few: "{count} b", other: "{count} c" },
            },
          }),
        ],
      ]),
    });
    expect(onlyProblem(problems)).toMatch(/plural form many is missing. ru has: .*few/);
  });

  test("is empty, or not of the right shape", () => {
    expect(
      onlyProblem(problemsOf({ ...japanese, title: { from: "Settings", text: " " } })),
    ).toContain('"title" (日本語): The text is empty');
    expect(onlyProblem(problemsOf({ ...japanese, title: "設定" }))).toContain('{ "from"');
  });
});

describe("English is a problem when", () => {
  test("`about` is empty, or leaves out a variable", () => {
    const empty = onlyProblem(
      problemsOf(japanese, { ...english, title: { about: " ", en: "Settings" } }),
    );
    expect(empty).toContain(
      'apps/web/src/app/settings.messages.ts: "title": `about` is empty. Say',
    );
    const en = english["missing"]?.en ?? "";
    expect(
      onlyProblem(problemsOf(japanese, { ...english, missing: { about: "A folder is gone", en } })),
    ).toContain("`about` does not say what {folder} is");
  });

  test("its plural forms do not say the number", () => {
    const en = { one: "One change", other: "Some changes" };
    const problems = problemsOf(
      { unsent: { from: en, text: { other: "変更" } } },
      { unsent: { about: "How many", en } },
    );
    expect(onlyProblem(problems)).toContain("has to say {count}");
  });

  test("a form has a variable `other` has not, which the types cannot see", () => {
    const en = { one: "{count} change in {vault}", other: "{count} changes" };
    const problems = problemsOf(
      { unsent: { from: en, text: { other: "{count}" } } },
      { unsent: { about: "How many", en } },
    );
    expect(onlyProblem(problems)).toContain('English has no {vault} in "one"');
  });
});

describe("the files", () => {
  const files = new Map([
    ["en/guide.md", ""],
    ["ja/guide.md", ""],
    ["ja/web/settings.json", JSON.stringify(japanese)],
  ]);
  const languages = { en: "English", ja: "日本語" };
  const areas = [areaOf(english)];

  test("are one for each area, none left over, none without its language's guide", () => {
    expect(
      onlyProblem(findProblems({ areas: [...areas, areaOf({}, "tasks")], languages, files })),
    ).toContain("ja/web/tasks.json: the 日本語 translation of apps/web/src/app/tasks.messages.ts");
    expect(
      onlyProblem(
        findProblems({ areas, languages, files: new Map([...files, ["ja/web/old.json", "{}"]]) }),
      ),
    ).toContain("ja/web/old.json: no area or language has this file. Remove it");
    const guideless = new Map(files);
    guideless.delete("ja/guide.md");
    expect(onlyProblem(findProblems({ areas, languages, files: guideless }))).toContain(
      "ja/guide.md: the guide to writing 日本語 is missing",
    );
    const broken = new Map([...files, ["ja/web/settings.json", "{"]]);
    expect(onlyProblem(findProblems({ areas, languages, files: broken }))).toContain("not a JSON");
  });

  test("have each area once", () => {
    const [first] = areas;
    const again = { ...areaOf(english), file: "apps/server/src/settings.messages.ts" };
    expect(
      findProblems({ areas: first === undefined ? [] : [first, again], languages, files }).join(),
    ).toContain('already has the area "settings"');
  });

  test("of a language added to the list are all it takes: its guide and one for each area", () => {
    const withFrench = { ...languages, fr: "Français" };
    expect(findProblems({ areas, languages: withFrench, files })).toEqual([
      expect.stringContaining("fr/guide.md: the guide to writing Français is missing"),
      expect.stringContaining("fr/web/settings.json: the Français translation of"),
    ]);
  });
});

describe("the names Kushi gives files", () => {
  const names: Record<string, Defined> = {
    untitled: { about: "File name", en: "Untitled" },
    conflictMark: { about: "After the name. {when} is the time", en: " (Kushi conflict {when})" },
  };
  const problemsWith = (untitled: string, conflictMark: string, messages = names) =>
    findProblems({
      areas: [areaOf(messages, "file-names")],
      languages: { en: "English", ja: "日本語" },
      files: new Map([
        ["en/guide.md", ""],
        ["ja/guide.md", ""],
        [
          "ja/web/file-names.json",
          JSON.stringify({
            untitled: { from: messages["untitled"]?.en, text: untitled },
            conflictMark: { from: messages["conflictMark"]?.en, text: conflictMark },
          }),
        ],
      ]),
    });

  test("may be another word, in brackets of either width", () => {
    expect(problemsWith("無題", "（Kushi 競合 {when}）")).toEqual([]);
    expect(problemsWith("無題", " (Kushi 競合コピー {when})")).toEqual([]);
  });

  test.each(["無題/新規", "無題?", "無題: 1", ".無題", "無題 ", "無題#1"])(
    "cannot be “%s”, which a file cannot be called everywhere",
    (untitled) => {
      expect(onlyProblem(problemsWith(untitled, "（Kushi 競合 {when}）"))).toContain(
        '"untitled" (日本語): a file cannot be called',
      );
    },
  );

  test.each([
    "（競合 {when}）",
    "（Kushi {when}）",
    "（Kushi 競合（{when}））",
    "【Kushi 競合 {when}】",
  ])("cannot mark a conflict copy as “%s”, which no device knows one by", (mark) => {
    const problem = onlyProblem(problemsWith("無題", mark));
    expect(problem).toContain('"conflictMark" (日本語)');
    expect(problem).toContain("（Kushi <one word> {when}）");
  });

  test("in English too", () => {
    const conflictMark = { about: "After the name. {when} is the time", en: " (conflict {when})" };
    expect(
      onlyProblem(problemsWith("無題", "（Kushi 競合 {when}）", { ...names, conflictMark })),
    ).toContain('apps/web/src/app/file-names.messages.ts: "conflictMark"');
  });
});

test("a page has no Chinese or Japanese but in its comments", () => {
  const page = (title: string) =>
    `<html>\n<!-- 開啟時\n的標題 -->\n<title>${title}</title>\n</html>`;
  expect(pageProblems("index.html", page("Kushi"))).toEqual([]);
  const problem = onlyProblem(pageProblems("index.html", page("筆記")));
  expect(problem).toContain("index.html:4: Chinese or Japanese");
  expect(problem).toContain("<area>.messages.ts");
});
