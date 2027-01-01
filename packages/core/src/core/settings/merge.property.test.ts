import * as fc from "fast-check";
import { expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { mergeSettingsTexts } from "./merge.ts";
import { parseSettingsFile, writeSettingsFile } from "./settings-file.ts";

const fields = (...known: readonly string[]) =>
  fc.dictionary(
    fc
      .oneof(fc.string(), fc.constantFrom("weekly", "__proto__", "toString"))
      .filter((name) => !known.includes(name)),
    fc.jsonValue(),
    { maxKeys: 3 },
  );

/** The text of any settings file; few moments, so that two often have the same one, said in two ways. */
const anySettings = fc
  .tuple(
    fields("version", "changedAt", "dailyNotes", "taskFolders", "weekStartsOn"),
    fields("folder", "subfolders", "template"),
    fc.constantFrom(
      "2026-12-23T09:00:00.000Z",
      "2026-12-23T17:00:00+08:00",
      "2026-12-23T10:00:00.000Z",
      "2026-12-23T08:59:59.999Z",
    ),
    fc.option(fc.constantFrom("日記", "工作/日誌"), { nil: undefined }),
    fc.option(fc.constantFrom("none", "year", "month"), { nil: undefined }),
    fc.option(fc.constantFrom("範本.md", "範本/每日.md"), { nil: undefined }),
    fc.option(
      fc.constantFrom(
        { folder: "專案" },
        { folder: "/" },
        { template: "範本/專案.md" },
        { folder: "專案", template: "範本/專案.md", later: 1 },
      ),
      { nil: undefined },
    ),
    fc.option(fc.constantFrom("sunday", "monday"), { nil: undefined }),
  )
  .map(([more, daily, changedAt, folder, subfolders, template, taskFolders, weekStartsOn]) =>
    JSON.stringify({
      ...more,
      version: 1,
      changedAt,
      dailyNotes: {
        ...daily,
        ...(folder === undefined ? {} : { folder }),
        ...(subfolders === undefined ? {} : { subfolders }),
        ...(template === undefined ? {} : { template }),
      },
      ...(taskFolders === undefined ? {} : { taskFolders }),
      ...(weekStartsOn === undefined ? {} : { weekStartsOn }),
    }),
  );

const merge = (theirs: string, ours: string): string => {
  const merged = mergeSettingsTexts(theirs, ours);
  return merged._tag === "Ok" ? merged.value : panic("not merged", merged.error);
};
const read = (text: string) => {
  const parsed = parseSettingsFile(text);
  return parsed._tag === "Ok" ? parsed.value : panic("not read", parsed.error);
};
const momentOf = (text: string) => Date.parse(read(text).changedAt);

test("neither the order nor the grouping of merges, nor merging again, changes the result", () => {
  fc.assert(
    fc.property(anySettings, anySettings, anySettings, (a, b, c) => {
      const merged = merge(a, merge(b, c));
      expect(merge(merge(a, b), c)).toBe(merged);
      expect(merge(merge(c, a), b)).toBe(merged);
      expect(merge(merge(b, merged), a)).toBe(merged);
      expect(merge(merged, merged)).toBe(merged);
    }),
  );
});

test("the result is the whole of the later one, its unknown fields as they were", () => {
  fc.assert(
    fc.property(anySettings, anySettings, (a, b) => {
      const merged = merge(a, b);
      expect([a, b]).toContain(merged);
      expect(momentOf(merged)).toBe(Math.max(momentOf(a), momentOf(b)));
    }),
  );
});

test("reading a file and writing it again keeps every field, those not known too", () => {
  fc.assert(
    fc.property(anySettings, (text) => {
      expect(JSON.parse(writeSettingsFile(read(text)))).toEqual(JSON.parse(text));
    }),
  );
});
