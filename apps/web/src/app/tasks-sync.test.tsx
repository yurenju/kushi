import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { TasksFile } from "@kushi/core/core/tasks/index.ts";
import { createAutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { edited, readTasks, TASKS, tasksIn } from "@kushi/core/sync/tasks-file-testing.ts";
import { fileSystemVault } from "../adapters/file-system-vault.ts";
import { inChromium } from "../editor/view/testing.ts";
import { createNotices } from "./notice/notices.ts";
import { createTaskStore } from "./tasks/task-store.ts";
import { storedIn, taskTitles } from "./tasks/testing.ts";
import { unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

/** The time `hour` hours into 23 December 2026, when these tests take place. */
const at = (hour: number) => new Date(2026, 11, 23, hour);
/** The same, as an edit of the tasks file has it. */
const minuteOf = (hour: number) => (at(hour).getTime() - Date.UTC(2026, 11, 23, 9)) / 60_000;

/** `text`, a tasks file's, with a task added on the other device, whose ID is its title. */
const added = (text: string | undefined, title: string, hour = 8): string =>
  edited(text, { task: title, changeId: `add-${title}`, set: { title }, minute: minuteOf(hour) });

const HOTEL = added(undefined, "訂旅館", 7);

/** The app at `path`, at 09:00, on a Kushi server whose tasks file is `start`, and another device. */
const openApp = async (start: string, path = "/tasks") => {
  const app = await openWithPhone({ "想法.md": "# 想法\n", [TASKS]: start }, path, at(9));
  const tasksOnServer = async () => storedIn((await app.onServer(TASKS))?.text).tasks;
  return {
    ...app,
    /** The other device changes the tasks on the server. */
    changeThere: (change: (text: string | undefined) => string) => app.changeThere(TASKS, change),
    tasksOnServer,
    titlesOnServer: async () => (await tasksOnServer()).map(({ title }) => title).toSorted(),
  };
};

const input = () => page.getByRole("textbox", { name: "新增任務" });
const add = async (...titles: readonly string[]) => {
  await userEvent.click(input());
  for (const title of titles) await userEvent.keyboard(`${title}{Enter}`);
};
/** The titles on the page, whatever their order. */
const titlesHere = () => taskTitles().map(String).toSorted();
const sorted = (...titles: readonly string[]) => titles.toSorted();

// What comes of two devices changing one task, or making the file: core's
// saved-tasks.test.ts online, and kushi-server-tasks.test.ts offline.
test.each(["online", "offline"] as const)(
  "%s, two devices each adding a task: both have both, with no conflict copy",
  async (how) => {
    const app = await openApp(HOTEL);
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    if (how === "offline") app.goOffline();
    await add("買票");
    // Online, the change here is not written yet when the other device's comes.
    if (how === "offline") app.clock.advance(1000);
    await expect.poll(() => app.vault.remote.pending()).toBe(how === "offline" ? 1 : 0);
    await app.changeThere((text) => added(text, "打包"));
    if (how === "offline") app.comeBack();
    else app.clock.advance(1000);
    await expect.poll(app.titlesOnServer).toEqual(sorted("訂旅館", "買票", "打包"));
    await expect.poll(titlesHere).toEqual(sorted("訂旅館", "買票", "打包"));
    expect(await app.filesOnServer()).toEqual(sorted("想法.md", TASKS));
    // And what is added next goes on from there.
    await add("換錢");
    app.clock.advance(1000);
    await expect.poll(app.titlesOnServer).toEqual(sorted("訂旅館", "買票", "打包", "換錢"));
  },
);

describe("a change another device makes", () => {
  test("shows on the open task page, what is typed staying as it is", async () => {
    const app = await openApp(HOTEL);
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await userEvent.click(input());
    await userEvent.keyboard("打到一半{ArrowLeft}");
    await app.changeThere((text) => added(text, "打包"));
    await expect.poll(titlesHere).toEqual(sorted("訂旅館", "打包"));
    await expect.element(input()).toHaveFocus();
    await userEvent.keyboard("了");
    await expect.element(input()).toHaveValue("打到一了半");
  });

  // A composition over CDP (docs/agents/editor-input.md): only Chromium.
  test.runIf(inChromium)("nor does it end a composition", async () => {
    const app = await openApp(HOTEL);
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await userEvent.click(input());
    const ended = vi.fn<() => void>();
    input().element().addEventListener("compositionend", ended);
    await cdp().send("Input.imeSetComposition", {
      text: "ㄌㄩˇ",
      selectionStart: 3,
      selectionEnd: 3,
    });
    await app.changeThere((text) => added(text, "打包"));
    await expect.poll(titlesHere).toEqual(sorted("訂旅館", "打包"));
    expect(ended).not.toHaveBeenCalled();
    await cdp().send("Input.insertText", { text: "旅" });
    await expect.element(input()).toHaveValue("旅");
  });
});

describe("offline, each device moving one of two tasks under the other", () => {
  const TWO = added(added(undefined, "陽台種菜", 7), "整理書櫃", 7);
  /** The task each is under, by the text of the tasks file or in the app's. */
  const parentsIn = ({ tasks }: TasksFile) =>
    Object.fromEntries(tasks.map(({ id, parent }) => [id, parent]));

  test.each([
    ["the move here first", 10, { 陽台種菜: "整理書櫃", 整理書櫃: null }],
    ["the move there first", 8, { 陽台種菜: null, 整理書櫃: "陽台種菜" }],
  ])("%s: it stands on both, the other closing a cycle", async (_, thereHour, expected) => {
    const app = await openApp(TWO);
    await expect.poll(taskTitles).toHaveLength(2);
    app.goOffline();
    const row = page.getByRole("listitem").filter({ hasText: "陽台種菜" });
    await userEvent.hover(row);
    await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "移到…底下" }));
    await userEvent.click(page.getByRole("option", { name: "整理書櫃" }));
    await expect.poll(taskTitles).toEqual(["整理書櫃"]);
    app.clock.advance(1000);
    await expect.poll(() => app.vault.remote.pending()).toBe(1);
    await app.changeThere((text) =>
      edited(text, {
        task: "整理書櫃",
        changeId: "there",
        set: { parent: "陽台種菜" },
        minute: minuteOf(thereHour),
      }),
    );
    app.comeBack();

    // Both moves are in the file, on the server as here, and one of the two is not made.
    const onServer = async () => readTasks((await app.onServer(TASKS))?.text ?? panic("no tasks"));
    const moves = async () =>
      (await onServer()).tasks.map(
        ({ changes }) => changes.filter(({ set }) => set.parent !== undefined).length,
      );
    await expect.poll(moves).toEqual([1, 1]);
    expect(parentsIn(await onServer())).toEqual(expected);
    const [under, top] = Object.entries(expected).toSorted(([, parent]) => (parent ? -1 : 1));
    // The other is under it, and neither is lost.
    await expect.poll(taskTitles).toEqual([top?.[0]]);
    await userEvent.click(page.getByRole("button", { name: `${top?.[0]}，修改標題` }));
    const list = page.getByRole("list", { name: `「${top?.[0]}」的子任務` });
    await expect.element(list.getByRole("checkbox", { name: under?.[0] ?? "" })).toBeVisible();
    expect(await app.filesOnServer()).toEqual(sorted("想法.md", TASKS));
  });
});

test("the tasks can be seen and added to offline, on a device that never opened the task page", async () => {
  const app = await openApp(HOTEL, "/");
  await expect.element(page.getByText("想法").first()).toBeVisible();
  // Downloaded once the vault is listed, with nothing to show for it.
  await expect.poll(() => app.cache.readNote(TASKS)).toBeDefined();
  app.goOffline();
  await userEvent.click(page.getByRole("complementary").getByRole("link", { name: "任務" }));
  await expect.poll(taskTitles).toEqual(["訂旅館"]);
  await add("買票");
  app.clock.advance(1000);
  await expect.poll(() => app.vault.remote.pending()).toBe(1);
  app.comeBack();
  await expect.poll(app.titlesOnServer).toEqual(sorted("訂旅館", "買票"));
});

/** The task store of a tab with `vault` open, at `hour`. */
const storeOn = async (vault: Parameters<typeof createTaskStore>[0]["vault"], hour: number) => {
  const clock = createManualClock(at(hour));
  const store = createTaskStore({
    vault,
    clock,
    autosaves: createAutosaveGroup(),
    notices: createNotices(clock),
  });
  await store.read();
  return store;
};

test("two tabs on one folder, both writing at once, keep what each added", async () => {
  const root = await navigator.storage.getDirectory();
  const folder = await root.getDirectoryHandle("tasks-two-tabs", { create: true });
  try {
    const tabs = await Promise.all([9, 10].map((hour) => storeOn(fileSystemVault(folder), hour)));
    for (const round of ["一", "二", "三"]) {
      tabs.forEach((store, tab) => store.add(`${round}${tab}`, null));
      await Promise.all(tabs.map((store) => store.flush()));
    }
    const file = await fileSystemVault(folder).readNote(TASKS);
    const titles = file._tag === "Ok" ? tasksIn(file.value.text) : [];
    expect(titles.toSorted()).toEqual(sorted("一0", "一1", "二0", "二1", "三0", "三1"));
  } finally {
    await root.removeEntry("tasks-two-tabs", { recursive: true });
  }
});
