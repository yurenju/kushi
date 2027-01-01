import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  changeDailyNotesFolder,
  changeDailyNotesSubfolders,
  changeDailyNotesTemplate,
  changeMaxEdge,
  changePublishing,
  changeTaskFoldersFolder,
  changeTaskFoldersTemplate,
  changeWeekStartsOn,
  emptySettingsFile,
  followMoves,
  VAULT_TOP,
} from "./settings.ts";
import { parseSettingsFile, writeSettingsFile } from "./settings-file.ts";
import { parseNotePath } from "../vault/index.ts";

const pathOf = (raw: string) => {
  const parsed = parseNotePath(raw);
  return parsed._tag === "Ok" ? parsed.value : panic("not a path");
};
const read = (text: string) => {
  const parsed = parseSettingsFile(text);
  return parsed._tag === "Ok" ? parsed.value : panic("the file is not read", parsed.error);
};
const at = (time: string) => new Date(`2026-12-23T${time}:00.000Z`);

/** As the spec (#444) has it. */
const EXAMPLE = `{
  "version": 1,
  "changedAt": "2026-12-23T09:00:00.000Z",
  "dailyNotes": {
    "folder": "日記"
  }
}
`;

describe("the settings file", () => {
  test("is written as the format says, and read back", () => {
    const file = changeDailyNotesFolder(emptySettingsFile, pathOf("日記"), at("09:00"));
    expect(writeSettingsFile(file)).toBe(EXAMPLE);
    expect(read(EXAMPLE).dailyNotes.folder).toBe("日記");
  });

  test("may begin with a BOM, and lack the daily notes", () => {
    const text = '\uFEFF{"version":1,"changedAt":"2026-12-23T09:00:00.000Z"}';
    expect(read(text).dailyNotes.folder).toBeUndefined();
  });

  test("keeps the fields it does not know, at both levels, when the folder is changed or let go of", () => {
    const text = JSON.stringify({
      version: 1,
      changedAt: "2026-12-23T09:00:00.000Z",
      dailyNotes: { folder: "日記", template: "範本/每日.md", weekly: true },
      calendar: { weekStart: 1 },
    });
    const rest = { calendar: { weekStart: 1 } };
    const daily = { template: "範本/每日.md", weekly: true };
    const moved = changeDailyNotesFolder(read(text), pathOf("日誌"), at("10:00"));
    expect(JSON.parse(writeSettingsFile(moved))).toEqual({
      version: 1,
      changedAt: "2026-12-23T10:00:00.000Z",
      dailyNotes: { folder: "日誌", ...daily },
      ...rest,
    });
    const none = changeDailyNotesFolder(moved, undefined, at("11:00"));
    expect(JSON.parse(writeSettingsFile(none))).toEqual({
      version: 1,
      changedAt: "2026-12-23T11:00:00.000Z",
      dailyNotes: daily,
      ...rest,
    });
  });

  test("has where new daily notes go; a file that does not say so is left not saying it", () => {
    expect(read(EXAMPLE).dailyNotes.subfolders).toBeUndefined();
    const changed = changeDailyNotesSubfolders(read(EXAMPLE), "month", at("10:00"));
    const text = writeSettingsFile(changed);
    expect(JSON.parse(text)).toEqual({
      version: 1,
      changedAt: "2026-12-23T10:00:00.000Z",
      dailyNotes: { folder: "日記", subfolders: "month" },
    });
    expect(read(text)).toEqual(changed);
  });

  test("has the template new daily notes start from, until it is let go of", () => {
    expect(read(EXAMPLE).dailyNotes.template).toBeUndefined();
    const chosen = changeDailyNotesTemplate(read(EXAMPLE), pathOf("範本/每日.md"), at("10:00"));
    const text = writeSettingsFile(chosen);
    expect(JSON.parse(text)).toEqual({
      version: 1,
      changedAt: "2026-12-23T10:00:00.000Z",
      dailyNotes: { folder: "日記", template: "範本/每日.md" },
    });
    expect(read(text)).toEqual(chosen);
    const none = changeDailyNotesTemplate(chosen, undefined, at("11:00"));
    expect(JSON.parse(writeSettingsFile(none))).toEqual({
      version: 1,
      changedAt: "2026-12-23T11:00:00.000Z",
      dailyNotes: { folder: "日記" },
    });
  });

  test("has where the folders of tasks go and what their notes start from, until they are let go of", () => {
    expect(read(EXAMPLE).taskFolders).toMatchObject({ folder: undefined, template: undefined });
    const into = changeTaskFoldersFolder(read(EXAMPLE), pathOf("專案"), at("10:00"));
    const both = changeTaskFoldersTemplate(into, pathOf("範本/專案.md"), at("10:01"));
    const text = writeSettingsFile(both);
    expect(JSON.parse(text)).toEqual({
      version: 1,
      changedAt: "2026-12-23T10:01:00.000Z",
      dailyNotes: { folder: "日記" },
      taskFolders: { folder: "專案", template: "範本/專案.md" },
    });
    expect(read(text)).toEqual(both);
    const none = changeTaskFoldersTemplate(
      changeTaskFoldersFolder(both, undefined, at("11:00")),
      undefined,
      at("11:01"),
    );
    expect(JSON.parse(writeSettingsFile(none))).not.toHaveProperty("taskFolders");
  });

  test("has the folders of tasks go to the vault's top level, which no move changes", () => {
    const file = changeTaskFoldersFolder(read(EXAMPLE), VAULT_TOP, at("10:00"));
    const text = writeSettingsFile(file);
    expect(JSON.parse(text)).toMatchObject({ taskFolders: { folder: "/" } });
    expect(read(text)).toEqual(file);
    expect(followMoves(file, new Map([[pathOf("專案"), pathOf("計畫")]]), at("11:00"))).toBe(file);
  });

  describe("follows what is moved", () => {
    test("the folder and the template of the tasks' folders, with the daily notes', as one change", () => {
      const tasks = changeTaskFoldersTemplate(
        changeTaskFoldersFolder(read(EXAMPLE), pathOf("生活/專案"), at("09:01")),
        pathOf("生活/範本/專案.md"),
        at("09:02"),
      );
      const moved = followMoves(
        tasks,
        new Map([[pathOf("生活"), pathOf("封存/生活")]]),
        at("10:00"),
      );
      expect(moved.taskFolders).toMatchObject({
        folder: "封存/生活/專案",
        template: "封存/生活/範本/專案.md",
      });
      expect(moved.dailyNotes.folder).toBe("日記");
      expect(moved.changedAt).toBe("2026-12-23T10:00:00.000Z");
    });

    const file = read(
      JSON.stringify({
        version: 1,
        changedAt: "2026-12-23T09:00:00.000Z",
        dailyNotes: { folder: "生活/日記", template: "生活/範本/每日.md" },
      }),
    );
    const after = (...moved: readonly (readonly [string, string])[]) => {
      const { changedAt, dailyNotes } = followMoves(
        file,
        new Map(moved.map(([from, to]) => [pathOf(from), pathOf(to)])),
        at("10:00"),
      );
      return [dailyNotes.folder, dailyNotes.template, changedAt.slice(11, 16)];
    };

    test.each([
      ["the folder", ["生活/日記", "日誌"], ["日誌", "生活/範本/每日.md", "10:00"]],
      ["the template", ["生活/範本/每日.md", "新.md"], ["生活/日記", "新.md", "10:00"]],
      [
        "a folder above both",
        ["生活", "舊/人生"],
        ["舊/人生/日記", "舊/人生/範本/每日.md", "10:00"],
      ],
      [
        "the folder into another",
        ["生活/日記", "生活/日記本/日記"],
        ["生活/日記本/日記", "生活/範本/每日.md", "10:00"],
      ],
    ] as const)("%s", (_, move, now) => {
      expect(after(move)).toEqual(now);
    });

    test("the files of a folder moved only in part: the template, not the folder still there", () => {
      expect(
        after(
          ["生活/日記/2026-12-22.md", "新/日記/2026-12-22.md"],
          ["生活/範本/每日.md", "新/範本/每日.md"],
        ),
      ).toEqual(["生活/日記", "新/範本/每日.md", "10:00"]);
    });

    test.each([
      ["a name that begins the same", ["生活/日", "生活/夜"]],
      ["a name it begins", ["生活/日記本", "生活/手帳"]],
      ["what is inside the folder", ["生活/日記/2026", "生活/日記/舊"]],
      ["something else", ["專案", "工作"]],
    ] as const)("not %s", (_, move) => {
      expect(after(move)).toEqual(["生活/日記", "生活/範本/每日.md", "09:00"]);
    });

    test("composed otherwise in the vault than in the settings", () => {
      const cafe = changeDailyNotesFolder(
        emptySettingsFile,
        pathOf("Cafe\u0301/日記"),
        at("09:00"),
      );
      const moved = new Map([[pathOf("Caf\u00e9"), pathOf("店")]]);
      expect(followMoves(cafe, moved, at("10:00")).dailyNotes.folder).toBe("店/日記");
    });

    test("with nothing set, is the same file", () => {
      const moved = new Map([[pathOf("日記"), pathOf("日誌")]]);
      expect(followMoves(emptySettingsFile, moved, at("10:00"))).toBe(emptySettingsFile);
    });
  });

  test("changed with the clock behind is still later than what it was", () => {
    const changed = changeDailyNotesFolder(read(EXAMPLE), pathOf("日誌"), at("08:00"));
    expect(changed.changedAt).toBe("2026-12-23T09:00:00.001Z");
  });

  test.each([
    ["not JSON", "{ 壞了", { _tag: "NotJson" }],
    ["a list", "[]", { _tag: "Malformed", where: "" }],
    ["no version", "{}", { _tag: "Malformed", where: "version" }],
    ["no time", '{"version":1}', { _tag: "Malformed", where: "changedAt" }],
    [
      "a time with no time zone",
      '{"version":1,"changedAt":"2026-12-23T09:00:00"}',
      { _tag: "Malformed", where: "changedAt" },
    ],
    [
      "daily notes of another kind",
      '{"version":1,"changedAt":"2026-12-23T09:00:00Z","dailyNotes":"日記"}',
      { _tag: "Malformed", where: "dailyNotes" },
    ],
    [
      "a folder that is no path",
      '{"version":1,"changedAt":"2026-12-23T09:00:00Z","dailyNotes":{"folder":"../日記"}}',
      { _tag: "Malformed", where: "dailyNotes.folder" },
    ],
    [
      "a template that is no path",
      '{"version":1,"changedAt":"2026-12-23T09:00:00Z","dailyNotes":{"template":["每日.md"]}}',
      { _tag: "Malformed", where: "dailyNotes.template" },
    ],
    [
      "a folder of the tasks' that is no path",
      '{"version":1,"changedAt":"2026-12-23T09:00:00Z","taskFolders":{"folder":"../專案"}}',
      { _tag: "Malformed", where: "taskFolders.folder" },
    ],
    [
      "a rule for subfolders it does not know",
      '{"version":1,"changedAt":"2026-12-23T09:00:00.000Z","dailyNotes":{"subfolders":"week"}}',
      { _tag: "Malformed", where: "dailyNotes.subfolders" },
    ],
  ])("with %s cannot be read, and says where", (_, text, problem) => {
    expect(parseSettingsFile(text)).toMatchObject({
      _tag: "Err",
      error: { _tag: "UnreadableSettingsFile", problem },
    });
  });

  test("of a newer version is told apart, whatever else is in it", () => {
    expect(parseSettingsFile('{"version":2,"dailyNotes":7}')).toMatchObject({
      _tag: "Err",
      error: { _tag: "NewerSettingsFile", version: 2 },
    });
  });
});

describe("how notes are published (發布)", () => {
  const text = `{
  "version": 1,
  "changedAt": "2026-12-30T09:00:00.000Z",
  "dailyNotes": {},
  "publishing": {
    "repo": "octo/blog",
    "branch": "main",
    "path": "posts/{date}_{name}/content.md",
    "url": "https://blog.example/{name}",
    "properties": [
      {
        "name": "title",
        "from": "typed",
        "value": "{title}"
      },
      {
        "name": "summary",
        "from": "typed",
        "optional": true
      },
      {
        "name": "draft",
        "from": "auto",
        "value": "false"
      },
      {
        "name": "categories",
        "from": "choice",
        "options": [
          "tech",
          "life"
        ],
        "list": true,
        "later": 1
      }
    ],
    "alsoLater": true
  }
}
`;

  test("is read, and written back as it was, with what this version does not know", () => {
    expect(read(text).publishing).toMatchObject({
      repo: "octo/blog",
      properties: [
        { name: "title", from: "typed", value: "{title}", optional: false, list: false },
        { name: "summary", from: "typed", value: "", optional: true },
        { name: "draft", from: "auto", value: "false" },
        { name: "categories", from: "choice", options: ["tech", "life"], list: true },
      ],
    });
    expect(writeSettingsFile(read(text))).toBe(text);
  });

  test("changes one part alone, and is not in a file with nothing to say of it", () => {
    const file = changePublishing(read(text), { repo: "octo/other" }, at("10:00"));
    expect(file.publishing).toEqual({ ...read(text).publishing, repo: "octo/other" });
    expect(read(EXAMPLE).publishing.repo).toBe("");
    expect(writeSettingsFile(read(EXAMPLE))).not.toContain("publishing");
  });

  test.each([
    ['"publishing": []', "publishing"],
    ['"publishing": {"repo": 1}', "publishing.repo"],
    ['"publishing": {"properties": [{"name": "a", "from": "elsewhere"}]}', "publishing.properties"],
    [
      '"publishing": {"properties": [{"name": "a", "from": "choice", "options": [1]}]}',
      "publishing.properties",
    ],
  ])("a file with %s is not read", (json, where) => {
    const file = `{"version": 1, "changedAt": "2026-12-30T09:00:00.000Z", ${json}}`;
    expect(parseSettingsFile(file)).toMatchObject({
      _tag: "Err",
      error: { problem: { _tag: "Malformed", where } },
    });
  });
});

describe("how large images converted to WebP are", () => {
  test("is in `images`, with what else is there; a file that does not say so is left not saying it", () => {
    expect(read(EXAMPLE).images.maxEdge).toBeUndefined();
    expect(writeSettingsFile(read(EXAMPLE))).toBe(EXAMPLE);
    const text = JSON.stringify({ ...JSON.parse(EXAMPLE), images: { quality: 90 } });
    const changed = changeMaxEdge(read(text), 1600, at("10:00"));
    const written = writeSettingsFile(changed);
    expect(JSON.parse(written)).toEqual({
      version: 1,
      changedAt: "2026-12-23T10:00:00.000Z",
      dailyNotes: { folder: "日記" },
      images: { maxEdge: 1600, quality: 90 },
    });
    expect(read(written).images.maxEdge).toBe(1600);
    const original = writeSettingsFile(changeMaxEdge(changed, "original", at("11:00")));
    expect(read(original).images.maxEdge).toBe("original");
  });

  test.each([[319], [16384], [1600.5], ["large"], [null]])(
    "%s is none: the file is not read",
    (maxEdge) => {
      const text = JSON.stringify({ ...JSON.parse(EXAMPLE), images: { maxEdge } });
      expect(parseSettingsFile(text)).toMatchObject({
        _tag: "Err",
        error: { problem: { _tag: "Malformed", where: "images.maxEdge" } },
      });
    },
  );
});

describe("the day weeks start on", () => {
  test("is at the top level, with all else as it was; a file that does not say so is left not saying it", () => {
    expect(read(EXAMPLE).weekStartsOn).toBeUndefined();
    expect(writeSettingsFile(read(EXAMPLE))).toBe(EXAMPLE);
    const text = JSON.stringify({ ...JSON.parse(EXAMPLE), calendar: { later: 1 } });
    const written = writeSettingsFile(changeWeekStartsOn(read(text), "monday", at("10:00")));
    expect(JSON.parse(written)).toEqual({
      version: 1,
      changedAt: "2026-12-23T10:00:00.000Z",
      dailyNotes: { folder: "日記" },
      weekStartsOn: "monday",
      calendar: { later: 1 },
    });
    expect(read(written).weekStartsOn).toBe("monday");
    const back = writeSettingsFile(changeWeekStartsOn(read(written), "sunday", at("11:00")));
    expect(read(back).weekStartsOn).toBe("sunday");
  });

  test.each([["saturday"], ["Monday"], [1], [null]])(
    "%s is none: the file is not read",
    (weekStartsOn) => {
      const text = JSON.stringify({ ...JSON.parse(EXAMPLE), weekStartsOn });
      expect(parseSettingsFile(text)).toMatchObject({
        _tag: "Err",
        error: { problem: { _tag: "Malformed", where: "weekStartsOn" } },
      });
    },
  );
});
