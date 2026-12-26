import { describe, expect, test } from "vitest";
import { vaultFilesOfPaths } from "../../core/links/index.ts";
import {
  addTask,
  changeTask,
  emptyTasksFile,
  mainNotesIn,
  type TaskEdit,
} from "../../core/tasks/index.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import { tasksUsing } from "./index.ts";

const FILES = ["專案/廚房/README.md", "專案/廚房/估價.md", "專案/廚房/圖/平面.png", "日記.md"].map(
  notePath,
);

/** The tasks of `tasks`, each what is set of it by its title, that lose something, as `title: what`. */
const using = (
  tasks: Readonly<Record<string, TaskEdit>>,
  deleting: { readonly folder?: string; readonly files?: readonly string[] },
): readonly string[] => {
  const file = Object.entries(tasks).reduce((last, [title, edit], index) => {
    const at = new Date(Date.UTC(2026, 11, 23, 9, index));
    const added = addTask(last, { id: title, title, day: null }, { at, changeId: `add-${index}` });
    return changeTask(added, title, edit, { at, changeId: `edit-${index}` });
  }, emptyTasksFile);
  const { folder } = deleting;
  const targets =
    folder === undefined
      ? (deleting.files ?? []).map(notePath)
      : FILES.filter((path) => path.startsWith(`${folder}/`));
  return tasksUsing(
    file,
    { files: vaultFilesOfPaths(FILES), mainNotes: mainNotesIn(FILES) },
    { targets: new Set(targets), folder: folder === undefined ? undefined : notePath(folder) },
  ).map(({ task, loses }) => `${task.title}: ${loses}`);
};

const KITCHEN = notePath("專案/廚房");

describe("the tasks using what is about to be deleted", () => {
  test("one linked to the folder, or to one inside it, not to one beside or above it", () => {
    const tasks = {
      廚房: { folder: KITCHEN },
      旁邊: { folder: notePath("專案/廚房二") },
      專案: { folder: notePath("專案") },
    };
    expect(using(tasks, { folder: "專案/廚房" })).toEqual(["廚房: folder"]);
    expect(using(tasks, { folder: "專案" })).toEqual([
      "專案: folder",
      "廚房: folderInside",
      "旁邊: folderInside",
    ]);
  });

  test("one linked to an empty folder, and to one spelled in another Unicode form", () => {
    expect(using({ a: { folder: notePath("空的") } }, { folder: "空的" })).toEqual(["a: folder"]);
    expect(using({ a: { folder: notePath("Cafe\u0301") } }, { folder: "Café" })).toEqual([
      "a: folder",
    ]);
  });

  test("one whose main note goes alone, not for another note of its folder", () => {
    const tasks = { 廚房: { folder: KITCHEN } };
    expect(using(tasks, { files: ["專案/廚房/README.md"] })).toEqual(["廚房: mainNote"]);
    expect(using(tasks, { files: ["專案/廚房/估價.md"] })).toEqual([]);
  });

  test("one whose description links there, from the top of the vault, or shows an image", () => {
    const tasks = {
      連結: { description: "先看 [[估價]]" },
      路徑: { description: "[估價](專案/廚房/估價.md)" },
      圖片: { description: "![[平面.png]]" },
      別的: { description: "[[日記]] `[[估價]]`" },
    };
    expect(using(tasks, { folder: "專案/廚房" })).toEqual([
      "連結: links",
      "路徑: links",
      "圖片: links",
    ]);
    expect(using(tasks, { files: ["專案/廚房/估價.md"] })).toEqual(["連結: links", "路徑: links"]);
  });

  test("each once, by the worst it loses, those first, and of them the ones to do; no deleted one", () => {
    const tasks: Readonly<Record<string, TaskEdit>> = {
      說明: { description: "[[估價]]" },
      做完: { folder: KITCHEN, description: "[[估價]]", status: "done" },
      取消: { folder: KITCHEN, status: "cancelled" },
      還沒: { folder: KITCHEN },
      刪了: { folder: KITCHEN, description: "[[估價]]", deleted: true },
    };
    expect(using(tasks, { folder: "專案/廚房" })).toEqual([
      "還沒: folder",
      "做完: folder",
      "取消: folder",
      "說明: links",
    ]);
  });
});
