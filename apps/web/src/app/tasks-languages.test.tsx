// The task screens in English and in Japanese: what they say, and that nothing is left in Chinese.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import type { Language } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { otherLanguageIn } from "./language-testing.ts";
import {
  finishedTasks,
  openAppOn,
  storedTask,
  taskGroups,
  tasksFileText,
} from "./tasks/testing.ts";
import { showOnPhone, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const at = "2026-12-22T01:00:00.000Z";

/** The app in `language` at `path`, its vault with nothing in it that is in another. */
const openIn = async (language: Language, path = "/tasks", note = "") => {
  await showIn(language);
  const trip = storedTask("Trip", { day: "2026-12-21", description: "By train" });
  const tasks = [
    trip,
    storedTask("Hotel", { parent: trip.id }),
    storedTask("Tickets", { parent: trip.id, status: "done" }, at),
    storedTask("Garden", { day: "2026-12-28", folder: "Garden" }),
    storedTask("Bank"),
    storedTask("Book", { status: "cancelled" }, at),
    storedTask("Milk", { status: "done" }, at),
  ];
  const files = {
    "Trip.md": note.replace("TRIP", trip.id),
    "Garden/README.md": "Beans\n",
    "Garden/Light.md": "",
    [taskStorePath]: tasksFileText(tasks),
  };
  const app = await openAppOn(createMemoryVault({ name: "Notes", files }), path);
  return { ...app, trip };
};

const button = (name: string | RegExp) => page.getByRole("button", { name });
const rowOf = (title: string) =>
  page.getByRole("main").getByRole("listitem").filter({ hasText: title }).first();
const labelsIn = (selector: string) =>
  Array.from(document.querySelectorAll(selector), (element) => element.ariaLabel);
const itemsShown = () =>
  Array.from(document.querySelectorAll(".menu:popover-open [role=menuitem]"), (item) =>
    item.textContent.trim(),
  );
const menuOf = async (title: string, name: string) => {
  await userEvent.hover(rowOf(title));
  await userEvent.click(rowOf(title).getByRole("button", { name }).first());
};
const answers = () =>
  Array.from(document.querySelectorAll("dialog[open] .dialog-actions button"), (each) =>
    each.textContent.trim(),
  );

test("the task page in English: dates, counts and statuses, Cancelled apart from Cancel", async () => {
  await openIn("en");
  await expect.element(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect.poll(taskGroups).toEqual([
    ["Today", "1", [["Trip", "Dec 21, overdue"]]],
    ["Later", "1", [["Garden", "Mon, Dec 28"]]],
    ["No date", "1", [["Bank", "Set a date"]]],
  ]);
  expect(labelsIn(".task-group")).toEqual([
    "Today, 1 not done",
    "Later, 1 not done",
    "No date, 1 not done",
    "Finished",
  ]);
  expect(labelsIn(".task-title")).toContain("Trip, has a description, edit title");
  expect(labelsIn(".task-progress")).toEqual(["2 subtasks, 1 done"]);
  await userEvent.click(button("Finished"));
  expect(finishedTasks()).toEqual([
    ["Tickets", "Done Dec 22"],
    ["Book", "Cancelled Dec 22"],
    ["Milk", "Done Dec 22"],
  ]);
  expect(await otherLanguageIn("main")).toEqual([]);

  await menuOf("Trip", "Menu for this task");
  expect(itemsShown()).toEqual(["Mark as cancelled", "Move under…", "Link a folder…", "Delete"]);
  await userEvent.click(page.getByRole("menuitem", { name: "Mark as cancelled" }));
  await expect
    .element(page.getByRole("dialog", { name: "Mark “Trip” as cancelled?" }))
    .toBeVisible();
  await expect.element(page.getByText("It has 1 unfinished subtask.")).toBeVisible();
  expect(answers()).toEqual(["Cancel only this one", "Cancel them all"]);
  expect(await otherLanguageIn("dialog[open]")).toEqual([]);
  await userEvent.keyboard("{Escape}");

  await menuOf("Bank", "Set a date for “Bank”");
  expect(itemsShown()).toEqual([
    "Today Dec 23",
    "Tomorrow Dec 24",
    "Next Monday Dec 28",
    "Choose a date…",
    "No date",
  ]);
  await userEvent.keyboard("{Escape}");
  await menuOf("Bank", "Menu for this task");
  await userEvent.click(page.getByRole("menuitem", { name: "Delete" }));
  await expect.element(page.getByText("Deleted “Bank”")).toBeVisible();
  expect(await otherLanguageIn(".notice")).toEqual([]);
});

test("the task page in Japanese", async () => {
  await openIn("ja");
  await expect.element(page.getByRole("heading", { name: "タスク" })).toBeVisible();
  await expect.poll(taskGroups).toEqual([
    ["今日", "1", [["Trip", "12月21日 期限切れ"]]],
    ["これから", "1", [["Garden", "12月28日(月)"]]],
    ["日付なし", "1", [["Bank", "日付を設定"]]],
  ]);
  await userEvent.click(button("完了済み"));
  expect(finishedTasks()).toEqual([
    ["Tickets", "12月22日 完了"],
    ["Book", "12月22日 キャンセル"],
    ["Milk", "12月22日 完了"],
  ]);
  expect(labelsIn(".finished-tasks .task-check")).toEqual([
    "Tickets",
    "Book、キャンセル済み",
    "Milk",
  ]);
  expect(await otherLanguageIn("main")).toEqual([]);

  await menuOf("Trip", "このタスクのメニュー");
  await userEvent.click(page.getByRole("menuitem", { name: "別のタスクの下に移動…" }));
  await expect.element(page.getByRole("dialog", { name: "「Trip」の移動先" })).toBeVisible();
  await expect.element(page.getByText("どのタスクの下にも置かない")).toBeVisible();
  expect(await otherLanguageIn("dialog[open]")).toEqual([]);
});

test.each([
  [
    "en",
    "Menu for this task",
    "Link a folder…",
    "Link “Trip” to which folder?",
    "Create a new folder…",
    "Create a new folder for “Trip”",
    /^Create it in/,
    "Create “Trip” in which folder?",
  ],
  [
    "ja",
    "このタスクのメニュー",
    "フォルダをリンク…",
    "「Trip」をどのフォルダにリンクしますか？",
    "新しいフォルダを作成…",
    "「Trip」の新しいフォルダを作成",
    /^作成先のフォルダ/,
    "「Trip」をどのフォルダに作成しますか？",
  ],
] as const)(
  "linking a task to a folder in %s",
  async (language, menu, item, which, newOne, title, where, whereTitle) => {
    await openIn(language);
    await menuOf("Trip", menu);
    await userEvent.click(page.getByRole("menuitem", { name: item }));
    await expect.element(page.getByRole("dialog", { name: which })).toBeVisible();
    expect(await otherLanguageIn("dialog[open]")).toEqual([]);
    await userEvent.click(page.getByRole("option", { name: newOne }));
    await expect.element(page.getByRole("dialog", { name: title })).toBeVisible();
    expect(await otherLanguageIn("dialog[open]")).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: where }));
    await expect.element(page.getByRole("dialog", { name: whereTitle })).toBeVisible();
    expect(await otherLanguageIn("dialog[open]")).toEqual([]);
  },
);

test.each([
  ["en", "Subtasks", "Files in this folder", "Add subtask"],
  ["ja", "サブタスク", "このフォルダのファイル", "サブタスクを追加"],
] as const)("a main note in %s", async (language, subtasks, files, add) => {
  await openIn(language, "/n/Garden/README.md");
  await expect.element(page.getByRole("region", { name: subtasks })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: files })).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: add })).toBeVisible();
  expect(await otherLanguageIn(".main-note-top, .main-note-files header")).toEqual([]);
});

test.each([
  ["en", "Dec 21, overdue", "+ Make a task", "Make “Buy stamps” a task"],
  ["ja", "12月21日 期限切れ", "＋ タスクにする", "「Buy stamps」をタスクにする"],
] as const)("the task lines of a note in %s", async (language, overdue, offer, makes) => {
  await openIn(language, "/n/Trip.md", "- [ ] Trip ^TRIP\n- [ ] Buy stamps\n");
  const tags = () => [...document.querySelectorAll<HTMLElement>(".kushi-task-tag")];
  await expect
    .poll(() => tags().map(({ dataset }) => dataset["text"]))
    .toEqual([overdue, undefined]);
  const [, stamps] = tags();
  expect(getComputedStyle(stamps ?? panic("no tag"), "::before").content).toBe(`"${offer}"`);
  expect(stamps?.ariaLabel).toBe(makes);
  // From the keyboard: the offer is drawn outside its element, where Firefox clicks nothing.
  const { left, top } = (
    stamps?.closest(".kushi-line") ?? panic("no line")
  ).getBoundingClientRect();
  await mouse.click(left + 30, top + 10);
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.poll(() => itemsShown().length).toBeGreaterThan(3);
  expect(await otherLanguageIn(".kushi-task-tag, .line-task-menu")).toEqual([]);
});

test.each([
  ["en", "More", ["Today", "Tomorrow", "Next Monday", "Choose a date…", "No date"]],
  ["ja", "その他", ["今日", "明日", "次の月曜日", "日付を選択…", "日付なし"]],
] as const)("a task's page on a phone in %s", async (language, menu, days) => {
  await showOnPhone();
  await openIn(language);
  await userEvent.click(button(/^Bank/));
  await expect.element(page.getByRole("heading", { name: /^Bank/, level: 1 })).toBeVisible();
  expect(await otherLanguageIn(".app-shell")).toEqual([]);
  await userEvent.click(page.getByRole("button", { name: menu, exact: true }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(await otherLanguageIn("dialog[open]")).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(document.querySelector(".main-note-about .task-date") ?? panic("no date"));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(Array.from(document.querySelectorAll(".day-chip"), (chip) => chip.textContent)).toEqual(
    days,
  );
  expect(await otherLanguageIn("dialog[open]")).toEqual([]);
});
