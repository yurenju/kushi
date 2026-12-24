import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  changeDailyNotesFolder,
  changeDailyNotesSubfolders,
  changeDailyNotesTemplate,
  emptySettingsFile,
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
