// The same note in several panes (窗格) as what it belongs to changes: its
// tasks, another device, the day it is of, and the task it is the main note
// (主筆記) of.
import { act } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { childPath } from "@kushi/core/core/vault/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerVault } from "../adapters/kushi-server-vault.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  clickAtEnd,
  editorAt,
  lineIn,
  linesIn,
  panes,
  shown,
  splitRight,
} from "./panes-testing.ts";
import {
  clickLineBox,
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { addressOf, renderApp, runInPalette, textsOf, unmountApps } from "./testing.tsx";
import { DAY, diary, filesOf, hint, moveTheMouse, NOTE as DAILY, typeOn } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";
import { copyMark } from "./vault/file-names.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const notices = () => textsOf(".notice");
const forAWhile = () => new Promise((resolve) => setTimeout(resolve, 60));
const undo = "{ControlOrMeta>}z{/ControlOrMeta}";
/** What is drawn after the line `line` for its task in each pane. */
const tagsOf = (line: number) =>
  panes().map((_, index) =>
    lineIn(index, line).querySelector("[data-text]")?.getAttribute("data-text"),
  );

describe("with another device on the same vault", () => {
  const NOTE = childPath(undefined, "旅行.md");
  const openTwice = async (text: string) => {
    const app = await openWithPhone(
      { [NOTE]: text },
      `/n/${encodeURIComponent(NOTE)}`,
      new Date(2026, 11, 23, 9),
    );
    await expect.poll(() => linesIn(0)).toEqual(text.split("\n"));
    await splitRight();
    return {
      ...app,
      noteThere: async () => (await app.onServer(NOTE))?.text,
      writeThere: (now: string) => app.changeThere(NOTE, () => now),
      save: () => act(async () => app.clock.advance(1500)),
    };
  };

  test("its change shows in both, and typing in each by turns goes there with no copy", async () => {
    const app = await openTwice("一\n二");
    await app.writeThere("一\n二\n三");
    await expect.poll(() => linesIn(0)).toEqual(["一", "二", "三"]);
    expect(linesIn(1)).toEqual(["一", "二", "三"]);
    for (const [index, typed] of ["甲", "乙", "丙", "丁"].entries()) {
      await clickAtEnd(index % 2, index % 2);
      await userEvent.keyboard(typed);
      await app.save();
    }
    await expect.poll(app.noteThere).toBe("一甲丙\n二乙丁\n三");
    expect(await app.filesOnServer()).toEqual([NOTE]);
    expect(notices()).toEqual([]);
  });

  test("typed in both offline, it goes there once back, in one piece", async () => {
    const app = await openTwice("一\n二");
    app.goOffline();
    await clickAtEnd(0, 0);
    await userEvent.keyboard("甲");
    await app.save();
    await clickAtEnd(1, 1);
    await userEvent.keyboard("乙");
    await app.save();
    expect(await app.noteThere()).toBe("一\n二");
    app.comeBack();
    await expect.poll(app.noteThere).toBe("一甲\n二乙");
    expect(linesIn(0)).toEqual(["一甲", "二乙"]);
    expect(await app.filesOnServer()).toEqual([NOTE]);
  });

  test.each([
    ["one pane", 1],
    ["two panes", 2],
  ])("changed there while typed in offline here, in %s: the same comes of it", async (_, count) => {
    const app = await openTwice("原本的");
    if (count === 1) {
      await userEvent.click(page.getByRole("button", { name: "關閉這一格" }).last());
    }
    await expect.poll(() => panes().length).toBe(count);
    app.goOffline();
    await clickAtEnd(0, 0);
    await userEvent.keyboard("左");
    await clickAtEnd(count - 1, 0);
    await userEvent.keyboard("右");
    await app.save();
    await app.writeThere("那台的");
    app.comeBack();
    await expect.poll(app.filesOnServer).toHaveLength(2);
    await moveTheMouse();
    await expect.poll(() => linesIn(count - 1)).toEqual(linesIn(0));
    const [copy] = (await app.filesOnServer()).filter((path) => path !== NOTE);
    const texts = [await app.noteThere(), (await app.onServer(copy ?? NOTE))?.text];
    expect(new Set(texts)).toEqual(new Set(["原本的左右", "那台的"]));
    await expect.poll(() => linesIn(0)).toEqual([await app.noteThere()]);
    // The sync kept both, and the sync status tells of it: no notice, however many panes.
    await forAWhile();
    expect(notices()).toEqual([]);
  });

  test.runIf(inChromium)(
    "its change does not break off a word being composed, and comes to both after it",
    async () => {
      const app = await openTwice("我想\n二");
      await clickAtEnd(1, 0);
      const compose = (text: string) =>
        cdp().send("Input.imeSetComposition", {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
      await compose("ㄓㄨˋ");
      await app.writeThere("我想\n二\n三");
      await forAWhile();
      await compose("注音");
      expect(linesIn(1)).toEqual(["我想注音", "二"]);
      expect(linesIn(0)).toEqual(["我想", "二"]);
      await cdp().send("Input.insertText", { text: "注音" });
      await app.save();
      // As with one pane: both changed it, so both are kept, and the word is in one of them, once.
      await expect.poll(app.filesOnServer).toHaveLength(2);
      const files = await app.filesOnServer();
      const texts = await Promise.all(files.map(async (path) => (await app.onServer(path))?.text));
      expect(new Set(texts)).toEqual(new Set(["我想\n二\n三", "我想注音\n二"]));
      await expect.poll(() => linesIn(0)).toEqual(["我想", "二", "三"]);
      expect(linesIn(1)).toEqual(["我想", "二", "三"]);
    },
  );
});

test("over a server's size limit it is said once, and cut down in the other pane it is written", async () => {
  const server = createMemoryServerVault(
    { files: { "a.md": "字" } },
    { limits: { attachment: 1_000, note: 30, unhashedUpload: 1_000 } },
  );
  const clock = createManualClock();
  const vault = kushiServerVault("日記本", server, { copyMark });
  await renderApp("/n/a.md", fakeVaultSource({ start: { _tag: "Ready", vault } }), { clock });
  await expect.poll(() => linesIn(0)).toEqual(["字"]);
  await splitRight();
  await clickAtEnd(0, 0);
  await userEvent.keyboard("一二三四五六七八九十");
  clock.advance(1000);
  await expect.poll(notices).toEqual(["「a」超過 30 B 的上限，沒有存進去。刪掉一些內容就會再存。"]);
  expect(linesIn(1)).toEqual(["字一二三四五六七八九十"]);
  await clickAtEnd(1, 0);
  await userEvent.keyboard("{Backspace}{Backspace}");
  clock.advance(1000);
  await expect.poll(notices).toEqual([]);
  expect(linesIn(0)).toEqual(["字一二三四五六七八"]);
});

describe("task lines", () => {
  const openTasks = async () => {
    const task = storedTask("訂旅館", { day: "2026-12-23" });
    const vault = vaultOf({
      "旅行.md": `- [ ] 訂旅館 ^${task.id}\n- [ ] 買票\n正文`,
      [taskStorePath]: tasksFileText([task]),
    });
    const app = await openAppOn(vault, "/n/旅行.md");
    await expect.poll(() => tagsOf(0)).toEqual(["今天"]);
    await splitRight();
    await expect.poll(() => tagsOf(0)).toEqual(["今天", "今天"]);
    return app;
  };

  test("checked in one, the task is done and both say so; a title typed in one is the task's, and in both", async () => {
    const { vault, clock } = await openTasks();
    await clickLineBox(lineIn(1, 0));
    clock.advance(2000);
    await expect.poll(() => storedFile(vault).tasks[0]?.status).toBe("done");
    expect(linesIn(0)[0]).toBe("- [x] 訂旅館");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("兩晚");
    // The other pane is typed in: nothing more is typed on that line.
    await clickAtEnd(1, 2);
    clock.advance(2000);
    await expect.poll(() => storedFile(vault).tasks[0]?.title).toBe("訂旅館兩晚");
    expect(linesIn(1)[0]).toBe("- [x] 訂旅館兩晚");
  });

  test("made a task from one, a box has its tag in both, and undone in the other it has in neither", async () => {
    const { vault, clock } = await openTasks();
    await clickAtEnd(1, 1);
    await runInPalette("變成任務或改期…");
    await userEvent.click(page.getByRole("menuitem", { name: /^今天/u }));
    await expect.poll(() => tagsOf(1)).toEqual(["今天", "今天"]);
    clock.advance(2000);
    await expect.poll(() => storedFile(vault).tasks.length).toBe(2);
    await clickAtEnd(0, 2);
    await userEvent.keyboard(undo);
    await expect.poll(() => tagsOf(1)).not.toContain("今天");
  });

  test("the question of the tasks below shows where the box was pressed, and both follow the answer", async () => {
    const trip = storedTask("旅行", { day: "2026-12-23" });
    const below = storedTask("訂旅館", { parent: trip.id });
    const vault = vaultOf({
      "旅行.md": `- [ ] 旅行 ^${trip.id}\n正文`,
      [taskStorePath]: tasksFileText([trip, below]),
    });
    await openAppOn(vault, "/n/旅行.md");
    await expect.poll(() => tagsOf(0)).toEqual(["今天"]);
    await splitRight();
    await expect.poll(() => tagsOf(0)).toEqual(["今天", "今天"]);
    await clickLineBox(lineIn(0, 0));
    await expect.element(page.getByRole("dialog")).toBeVisible();
    expect(page.getByRole("dialog").elements()).toHaveLength(1);
    expect(linesIn(1)[0]).toBe("- [ ] 旅行");
    await userEvent.click(page.getByRole("dialog").getByRole("button").last());
    await expect.poll(() => linesIn(0)[0]).toBe("- [x] 旅行");
    expect(linesIn(1)[0]).toBe("- [x] 旅行");
  });
});

describe("a day with no note yet, in two panes", () => {
  const openDay = async (vault = diary()) => {
    const app = await openAppOn(vault, DAY);
    await expect.poll(() => linesIn(0)).toEqual([""]);
    await splitRight();
    return app;
  };

  test("is made once by what is typed in both, which go on as they are", async () => {
    const { vault, clock, router } = await openDay();
    expect(panes().map((pane) => pane.querySelectorAll(".daily-tasks").length)).toEqual([1, 1]);
    const editors = [editorAt(0), editorAt(1)];
    await clickAtEnd(0, 0);
    await typeOn("左");
    expect(linesIn(1)).toEqual(["左"]);
    await clickAtEnd(1, 0);
    await typeOn("右");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(DAILY)).toBe("左右");
    await expect.poll(() => addressOf(router)).toBe(`/n/${DAILY}`);
    await expect.poll(shown).toEqual(["2026-12-23", "「2026-12-23」"]);
    expect([editorAt(0), editorAt(1)]).toEqual(editors);
    await clickAtEnd(0, 0);
    await typeOn("再");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(DAILY)).toBe("左右再");
    expect(linesIn(1)).toEqual(["左右再"]);
    const daily = (await filesOf(vault)).filter((path) => path.startsWith("日記/2026-12-23"));
    expect(daily).toEqual([DAILY]);
  });

  test("shows the note made elsewhere in both, while nothing is typed", async () => {
    const { vault } = await openDay();
    vault.writeOutside(DAILY, "別處寫的");
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => linesIn(0)).toEqual(["別處寫的"]);
    await expect.poll(() => linesIn(1)).toEqual(["別處寫的"]);
    // Said no more, that there is no note: what is under it has moved up.
    await expect.element(hint().first()).not.toBeInTheDocument();
    await clickAtEnd(0, 0);
    await typeOn("左");
    expect(linesIn(1)).toEqual(["別處寫的左"]);
  });

  test("closed in one, what was typed is still to be made by the other", async () => {
    const { vault, clock } = await openDay();
    await clickAtEnd(1, 0);
    await typeOn("右");
    await moveTheMouse();
    await userEvent.click(page.getByRole("button", { name: "關閉這一格" }).last());
    await expect.poll(shown).toEqual(["「2026-12-23」"]);
    expect(linesIn(0)).toEqual(["右"]);
    expect(vault.textOf(DAILY)).toBeUndefined();
    clock.advance(1000);
    await expect.poll(() => vault.textOf(DAILY)).toBe("右");
  });
});

test("a main note is one text under its task's title in each", async () => {
  const task = storedTask("陽台種菜", { folder: "專案/陽台種菜" });
  const README = "專案/陽台種菜/README.md";
  const vault = vaultOf({ [README]: "為什麼要種菜", [taskStorePath]: tasksFileText([task]) });
  const { clock } = await openAppOn(vault, `/n/${README}`);
  await expect.poll(() => linesIn(0)).toEqual(["為什麼要種菜"]);
  await splitRight();
  const titles = () => page.getByRole("heading", { name: "陽台種菜", level: 1 }).elements();
  await expect.poll(titles).toHaveLength(2);
  await clickAtEnd(0, 0);
  await userEvent.keyboard("呢");
  expect(linesIn(1)).toEqual(["為什麼要種菜呢"]);
  clock.advance(1000);
  await expect.poll(() => vault.textOf(README)).toBe("為什麼要種菜呢");
});
