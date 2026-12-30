import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  type ArticleProperty,
  fillIn,
  fixedValue,
  isArticleName,
  isArticlePath,
  isBranch,
  isRepo,
  isSetUp,
  isWebAddress,
  noPublishing,
  pathRuleProblem,
  propertyProblem,
  readYaml,
  urlRuleProblem,
  usableProperties,
  yamlOf,
} from "./index.ts";

describe("text written in YAML", () => {
  test.each([
    ["日漫買得到卻看不懂", "日漫買得到卻看不懂"],
    ["2026-12-30_naruhodo", "2026-12-30_naruhodo"],
    ["C# 入門", "C# 入門"],
    ["他說「好」", "他說「好」"],
  ])("%s needs no quotes", (text, yaml) => {
    expect(yamlOf(text)).toBe(yaml);
  });

  test.each([
    ["標題: 副標題", '"標題: 副標題"'],
    ["第一章 # 草稿", '"第一章 # 草稿"'],
    ['"引號"開頭', '"\\"引號\\"開頭"'],
    ["- 不是清單", '"- 不是清單"'],
    ["true", '"true"'],
    ["No", '"No"'],
    ["null", '"null"'],
    ["2026-12-30", '"2026-12-30"'],
    ["42", '"42"'],
    ["1_000", '"1_000"'],
    ["12:30", '"12:30"'],
    ["[清單]", '"[清單]"'],
    ["", '""'],
    [" 前面有空白", '" 前面有空白"'],
    ["兩\n行", '"兩\\n行"'],
    ["draft: true\u0085", '"draft: true\\u0085"'],
  ])("%j is quoted, to be read back as it is", (text, yaml) => {
    expect(yamlOf(text)).toBe(yaml);
    expect(readYaml(yaml)?.text).toBe(text);
  });

  test("a fixed value is YAML of its own, and text where it cannot be", () => {
    expect(fixedValue("false").yaml).toBe("false");
    expect(fixedValue("2026-12-30").yaml).toBe("2026-12-30");
    expect(fixedValue('"42"').yaml).toBe('"42"');
    expect(fixedValue("a: b").yaml).toBe('"a: b"');
    expect(fixedValue("a # b").yaml).toBe('"a # b"');
    expect(fixedValue("[a").yaml).toBe('"[a"');
  });
});

test.each([
  ["plain  # 註解", { text: "plain", yaml: "plain" }],
  ["'it''s'", { text: "it's", yaml: "'it''s'" }],
  ["~", { text: "", yaml: "~" }],
  ["-1", { text: "-1", yaml: "-1" }],
  ["[a, b]", undefined],
  ["|-", undefined],
  ["&a b", undefined],
  ['"open', undefined],
  // What PyYAML writes for an emoji, and other escapes JSON has none of.
  [String.raw`"\U0001F600 hi"`, { text: "😀 hi", yaml: String.raw`"\U0001F600 hi"` }],
  [
    String.raw`"\ud83d\ude00 \x41\_\N"`,
    { text: "😀 A\u00a0\u0085", yaml: String.raw`"\ud83d\ude00 \x41\_\N"` },
  ],
  [String.raw`"\T"`, undefined],
  [String.raw`"\UFFFFFFFF"`, undefined],
  [String.raw`"\u12"`, undefined],
  ['"\u0001"', undefined],
])("reads %j", (yaml, value) => {
  expect(readYaml(yaml)).toEqual(value);
});

test("reads whatever is in quotes, or does not, and never throws", () => {
  const inside = fc.string({
    unit: fc.constantFrom("\\", '"', "'", "U", "u", "x", "N", "T", "0", "F", "\t", "\u0001", " "),
  });
  fc.assert(
    fc.property(inside, (text) => {
      readYaml(`"${text}"`);
      expect(readYaml(yamlOf(text))?.text).toBe(text);
    }),
  );
});

test("fills in the variables once", () => {
  const variables = { date: "2026-12-30", name: "naruhodo", title: "{name}" };
  expect(fillIn("{year}/{date}_{name} {title} {else}", variables)).toBe(
    "2026/2026-12-30_naruhodo {name} {else}",
  );
});

test.each([
  ["naruhodo", true],
  ["naruhodo-2", true],
  ["", false],
  ["Naruhodo", false],
  ["-a", false],
  ["a--b", false],
  ["a_b", false],
  ["日漫", false],
  ["a/b", false],
])("%j as an English name: %s", (name, isName) => {
  expect(isArticleName(name)).toBe(isName);
});

test("knows a repo and a branch", () => {
  expect(["octo/blog", "octo-1/my.blog_2"].every(isRepo)).toBe(true);
  expect(
    ["blog", "octo/", "octo/..", "octo/a/b", "octo/a?b", "https://github.com/octo/blog"].some(
      isRepo,
    ),
  ).toBe(false);
  expect(["main", "feature/x"].every(isBranch)).toBe(true);
  expect(
    ["", "a b", "a..b", "/a", "a/", "a//b", ".a", "a.lock", "a?b", "a\\b"].some(isBranch),
  ).toBe(false);
});

test("a path stays in the repo, below a folder", () => {
  expect(["posts/a.md", "src/內容/a b.md"].every(isArticlePath)).toBe(true);
});
test.each([
  "a.md",
  "/a/b.md",
  "a//b.md",
  "../a.md",
  "a/./b.md",
  "a/../../b.md",
  "a\\b/c.md",
  "a/b\n.md",
  ".git/config",
  "a/.GIT/b",
  "a/",
])("%j is no place for an article", (path) => {
  expect(isArticlePath(path)).toBe(false);
});

test("only a web address may be opened", () => {
  expect(isWebAddress("https://blog.example/posts/a")).toBe(true);
  expect(
    ["javascript:alert(1)", "https://", "blog.example", "https://a b", "data:text/html,a"].some(
      isWebAddress,
    ),
  ).toBe(false);
  // No browser opens these.
  expect(["https://a%zz/x", "https://a:b/", "https://[a/"].some(isWebAddress)).toBe(false);
});

test.each([
  ["src/posts/{year}/{date}_{name}/content.md", undefined],
  ["", "empty"],
  ["posts/{name}.md", "nameNotInFolder"],
  ["{name}/{slug}.md", "unknownVariable"],
  ["{name}/{title}.md", "unknownVariable"],
  ["../{name}/content.md", "notAPath"],
  ["{name}", "notAPath"],
])("the rule %j for a place: %s", (rule, problem) => {
  expect(pathRuleProblem(rule)).toBe(problem);
});

test.each([
  ["https://blog.example/{date}_{name}", undefined],
  ["", "empty"],
  ["blog.example/{name}", "notAnAddress"],
  ["https://blog.example/{title}", "unknownVariable"],
])("the rule %j for an address: %s", (rule, problem) => {
  expect(urlRuleProblem(rule)).toBe(problem);
});

const auto = (name: string, value: string): ArticleProperty => ({
  name,
  from: "auto",
  value,
  list: false,
  unknown: {},
});

test("says what is wrong with a property", () => {
  expect(propertyProblem(auto("date", "{date}"), [])).toBeUndefined();
  expect(propertyProblem(auto(" ", "a"), [])).toBe("noName");
  expect(propertyProblem(auto("published_to", "a"), [])).toBe("kushis");
  expect(propertyProblem(auto("date", "a"), [auto("date", "b")])).toBe("nameTaken");
  expect(propertyProblem(auto("date", ""), [])).toBe("noValue");
  const choice: ArticleProperty = {
    name: "a",
    from: "choice",
    options: [],
    list: false,
    unknown: {},
  };
  expect(propertyProblem(choice, [])).toBe("noOptions");
});

test("properties with something wrong do not count, nor do settings with a part missing", () => {
  const properties = [auto("date", "1"), auto("date", "2"), auto("published", "3")];
  const settings = {
    ...noPublishing,
    repo: "octo/blog",
    branch: "main",
    path: "posts/{name}/content.md",
    url: "https://blog.example/{name}",
    properties,
  };
  expect(usableProperties(settings)).toEqual([properties[0]]);
  expect(isSetUp(settings)).toBe(true);
  expect(isSetUp({ ...settings, branch: "" })).toBe(false);
});
