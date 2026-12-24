import { expect, test } from "vitest";
import { mergerFor } from "./merging.ts";

const settings = (hour: string, folder: string) =>
  JSON.stringify({ version: 1, changedAt: `2026-12-23T${hour}:00:00Z`, dailyNotes: { folder } });

test("only the tasks file and the settings file can be merged", () => {
  expect(mergerFor(".kushi/tasks.json")).toBeDefined();
  expect(mergerFor(".kushi/settings.json")).toBeDefined();
  expect(mergerFor("散步.md")).toBeUndefined();
  expect(mergerFor("settings.json")).toBeUndefined();
  expect(mergerFor(".kushi/tasks（Kushi 衝突 12-10 09.05）.json")).toBeUndefined();
  expect(mergerFor(".kushi/settings（Kushi 衝突 12-10 09.05）.json")).toBeUndefined();
});

test("of two settings files, the one changed later is the result, on either side", () => {
  const merge = mergerFor(".kushi/settings.json");
  const [earlier, later] = [settings("09", "日記"), settings("10", "日誌")];
  expect(merge?.(earlier, later)).toEqual({ _tag: "Ok", value: later });
  expect(merge?.(later, earlier)).toEqual({ _tag: "Ok", value: later });
});

test.each([
  ["cannot be read", "{ 壞了"],
  ["is of a newer version", '{"version":2}'],
])("settings are not merged when either %s", (_, other) => {
  const merge = mergerFor(".kushi/settings.json");
  expect(merge?.(other, settings("09", "日記"))).toMatchObject({ _tag: "Err" });
  expect(merge?.(settings("09", "日記"), other)).toMatchObject({ _tag: "Err" });
});
