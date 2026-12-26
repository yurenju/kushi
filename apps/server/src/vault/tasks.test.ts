import { expect, test } from "vitest";
import {
  addTask,
  changeTask,
  descriptionChangeOf,
  emptyTasksFile,
  reapplyTasks,
} from "@kushi/core/core/tasks/index.ts";
import { addedTaskOf, descriptionVersion } from "./tasks.ts";

test("an added task kept before tasks had descriptions still answers, at no version", () => {
  const kept = { id: "a", title: "訂旅館 #旅行", status: "open", day: null };
  expect(addedTaskOf(JSON.stringify(kept))).toEqual({
    ...kept,
    tags: ["旅行"],
    description: "",
    version: "",
    parent: null,
    folder: null,
    mainNote: null,
  });
});

test("a description written before another was moved to the main note, and synced after, is another version", () => {
  const stamp = (hour: number, changeId: string) => ({
    at: new Date(Date.UTC(2026, 11, 24, hour)),
    changeId,
  });
  const made = addTask(
    emptyTasksFile,
    { id: "a", title: "種菜", day: null, description: "舊的" },
    stamp(1, "made"),
  );
  const offline = changeTask(made, "a", { description: "手機寫的" }, stamp(2, "phone"));
  const [task] = made.tasks;
  const moved = changeTask(made, "a", {}, stamp(3, "moved"), task && descriptionChangeOf(task)?.id);

  const synced = reapplyTasks(moved, offline.tasks);

  expect(moved.tasks.map(descriptionVersion)).toEqual(["moved"]);
  expect(synced.tasks.map(({ description }) => description)).toEqual(["手機寫的"]);
  expect(synced.tasks.map(descriptionVersion)).toEqual(["phone"]);
});
