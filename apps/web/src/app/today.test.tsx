// 今天: the day's tasks and its daily note, made only once something is written.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { filesIn } from "@kushi/core/core/vault/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { openAppOn, storedTask, tasksFileText, taskTitles, vaultOf } from "./tasks/testing.ts";
import {
  addressOf,
  asksToConfirmLeaving,
  comeBack,
  paletteRows,
  renderApp,
  openCommandPalette,
  runInPalette,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";
import { compose, editor } from "./typing-testing.ts";

afterEach(unmountApps);

const SETTINGS = ".kushi/settings.json";
const NOTE = "日記/2026-12-23.md";
const DAY = "/day/2026-12-23";

const settings = (daily: Readonly<Record<string, unknown>> = { folder: "日記" }) =>
  JSON.stringify({ version: 1, changedAt: "2026-12-20T09:00:00.000Z", dailyNotes: daily });

/** A vault whose daily notes are in 日記, with one of another day and a task for today. */
const diary = (files: Readonly<Record<string, string>> = {}) =>
  vaultOf({
    "日記/2026-12-22.md": "昨天的\n",
    [SETTINGS]: settings(),
    ".kushi/tasks.json": tasksFileText([storedTask("訂旅館", { day: "2026-12-23" })]),
    ...files,
  });

const treeOf = async (vault: MemoryVault) => {
  const listed = await vault.listTree();
  return listed._tag === "Ok" ? listed.value : panic("the vault does not list");
};
const filesOf = async (vault: MemoryVault) => filesIn(await treeOf(vault)).map(({ path }) => path);

const sidebar = () => page.getByRole("complementary");
const entry = () => sidebar().getByRole("link", { name: "今天" });
const hint = () => page.getByText(/^還沒有這一天的筆記。/);
const editorText = () => document.querySelector(".kushi-editor-text")?.textContent;
const notices = () => textsOf(".notice").join("");
/** The empty editor of a day with no note, ready to be typed in. */
const ready = async () => {
  await expect.element(hint()).toBeVisible();
  await expect.poll(() => document.activeElement?.className).toContain("kushi-editor-text");
};
/** Ends immersion, which holds an info notice back. */
const moveTheMouse = async () => {
  await mouse.move(300, 300);
  await mouse.move(310, 310);
};
/** Types at the caret, wherever it is. */
const typeOn = async (text: string) => {
  await userEvent.keyboard(text);
};

describe("opening today", () => {
  test("from the sidebar, between 搜尋 and 任務: the tasks, and where the note would go", async () => {
    const { vault, router } = await openAppOn(diary(), "/");
    const before = await filesOf(vault);
    expect(
      Array.from(document.querySelectorAll(".sidebar-head > .sidebar-entry"), (each) =>
        each.textContent.replace(/[⌘C].*$/, ""),
      ),
    ).toEqual(["搜尋", "今天", "任務"]);
    await expect.element(entry()).not.toHaveAttribute("aria-current");
    await userEvent.click(entry());
    await expect
      .element(hint())
      .toHaveTextContent("還沒有這一天的筆記。開始寫，就會建立 日記/2026-12-23.md");
    expect(addressOf(router)).toBe(DAY);
    await expect.element(entry()).toHaveAttribute("aria-current", "page");
    await expect.element(page.getByRole("heading", { level: 1, name: "2026-12-23" })).toBeVisible();
    // The folder the note would be in, to read only; the day too, once it has scrolled away.
    expect(textsOf(".top-bar .breadcrumb")).toEqual(["日記"]);
    expect(textsOf(".note-name-weekday")).toEqual(["週三"]);
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    // No file to name, move or print yet.
    await expect
      .element(page.getByRole("button", { name: "這篇筆記的選單" }))
      .not.toBeInTheDocument();
    expect(await filesOf(vault)).toEqual(before);
  });

  test("from the command palette", async () => {
    const { router } = await openAppOn(diary(), "/");
    await openCommandPalette();
    expect(paletteRows()).toContain("今天");
    await userEvent.keyboard("{Escape}");
    await runInPalette("今天");
    await ready();
    expect(addressOf(router)).toBe(DAY);
  });

  test("only looked at, it leaves no file or folder", async () => {
    const vault = diary({ [SETTINGS]: settings({ folder: "日記", subfolders: "month" }) });
    const before = await treeOf(vault);
    const { clock, router } = await openAppOn(vault, DAY);
    await ready();
    // Written and taken back again: there is still nothing in it.
    await userEvent.keyboard("a{Backspace}");
    clock.advance(5000);
    await router.navigate({ to: "/tasks" });
    await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
    expect(await treeOf(vault)).toEqual(before);
    expect(asksToConfirmLeaving()).toBe(false);
  });

  test("with a note, wherever in the folder, opens that; the way there leaves no trace", async () => {
    const there = "日記/舊的/2026-12-23.md";
    const { router } = await openAppOn(diary({ [there]: "寫過了\n" }), "/tasks");
    await userEvent.click(entry());
    await expect.poll(editorText).toBe("寫過了");
    expect(addressOf(router)).toBe(`/n/${there}`);
    await expect.element(entry()).toHaveAttribute("aria-current", "page");
    await expect.element(hint()).not.toBeInTheDocument();
    // Pressed there again, it stays as it is.
    const before = editor();
    await userEvent.click(entry());
    expect(editor()).toBe(before);
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/tasks");
  });

  test.each(["2026-02-30", "今天", "2026-12-23.md"])("/day/%s is no day", async (day) => {
    await openAppOn(diary(), `/day/${encodeURIComponent(day)}`);
    await expect.element(page.getByRole("heading", { name: "找不到筆記" })).toBeVisible();
  });

  test.each(["/", "/n/想法.md", "/tasks"])(
    "starting Kushi at %s stays there, not going to today by itself",
    async (place) => {
      const { router } = await openAppOn(diary(), encodeURI(place));
      await expect.element(entry()).toBeVisible();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(addressOf(router)).toBe(place);
      await expect.element(entry()).not.toHaveAttribute("aria-current");
    },
  );

  test("past midnight it is the new day; what is being written stays", async () => {
    const { vault, clock, router } = await openAppOn(
      diary(),
      DAY,
      new Date(2026, 11, 23, 23, 59, 59),
    );
    await ready();
    await typeOn("晚安");
    const written = editor();
    clock.advance(2000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("晚安");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(editor()).toBe(written);
    await expect.element(entry()).not.toHaveAttribute("aria-current");
    await userEvent.click(entry());
    await expect
      .element(hint())
      .toHaveTextContent("還沒有這一天的筆記。開始寫，就會建立 日記/2026-12-24.md");
    expect(addressOf(router)).toBe("/day/2026-12-24");
  });
});

describe("writing makes the note", () => {
  test("in the same editor, with the caret and undo as they were; back skips /day", async () => {
    const { vault, clock, router } = await openAppOn(diary(), "/tasks");
    await userEvent.click(entry());
    await ready();
    const first = editor();
    await typeOn("早安{ArrowLeft}");
    const top = first.getBoundingClientRect().top;
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早安");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(editor()).toBe(first);
    // Where it was written says so no more, but the text does not move under the caret.
    await expect.element(hint()).not.toBeVisible();
    expect(first.getBoundingClientRect().top).toBe(top);
    await typeOn("，");
    expect(editorText()).toBe("早，安");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早，安");
    // What was typed before the note was made can be taken back too.
    for (let times = 0; times < 4 && editorText() !== ""; times += 1) {
      await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    }
    await expect.poll(editorText).toBe("");
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}");
    await expect.poll(editorText).not.toBe("");
    // It is a note like any other now.
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "這篇筆記的選單" })).toBeInTheDocument();
    await expect.element(sidebar().getByTitle("日記/2026-12-23", { exact: true })).toBeVisible();
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/tasks");
  });

  test("with what was selected still selected", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("早安{Shift>}{ArrowLeft}{/Shift}");
    expect(document.getSelection()?.toString()).toBe("安");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早安");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(document.getSelection()?.toString()).toBe("安");
    await typeOn("餐");
    expect(editorText()).toBe("早餐");
  });

  test.runIf(inChromium)("with its first word still being composed", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    const first = editor();
    await compose("ㄗㄠ");
    clock.advance(5000);
    expect(vault.textOf(NOTE)).toBeUndefined();
    await compose("早");
    await cdp().send("Input.insertText", { text: "早" });
    clock.advance(1000);
    // The next one is under way as the note is made.
    await compose("ㄢ");
    await expect.poll(() => vault.textOf(NOTE)).toBe("早");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(editor()).toBe(first);
    await cdp().send("Input.insertText", { text: "安" });
    await expect.poll(editorText).toBe("早安");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早安");
  });

  test("left before it was saved, it is saved then; and opened again, it is there", async () => {
    const { vault, router } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("趕著走");
    await router.navigate({ to: "/tasks" });
    await expect.poll(() => vault.textOf(NOTE)).toBe("趕著走");
    expect(addressOf(router)).toBe("/tasks");
    await userEvent.click(entry());
    await expect.poll(editorText).toBe("趕著走");
    expect(addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test("not made, it says so and keeps the text, over leaving and coming back too", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    vault.failWrites(true);
    await typeOn("別弄丟");
    clock.advance(1000);
    await expect.poll(notices).toContain("「2026-12-23」沒有存進去。");
    expect(asksToConfirmLeaving()).toBe(true);
    expect(addressOf(router)).toBe(DAY);
    await router.navigate({ to: "/tasks" });
    await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
    await userEvent.click(entry());
    await expect.poll(editorText).toBe("別弄丟");
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(() => vault.textOf(NOTE)).toBe("別弄丟");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    await expect.poll(notices).toBe("");
    expect(asksToConfirmLeaving()).toBe(false);
    // Only once, and no copy of it.
    expect((await filesOf(vault)).filter((path) => path.includes("2026-12-23"))).toEqual([NOTE]);
  });

  test("offline, it waits with the other changes", async () => {
    const {
      clock,
      router,
      goOffline,
      comeBack: online,
      onServer,
      filesOnServer,
    } = await openWithPhone(
      { [SETTINGS]: settings(), "日記/2026-12-22.md": "昨天的\n" },
      DAY,
      new Date(2026, 11, 23, 9, 0),
    );
    await ready();
    goOffline();
    await typeOn("在火車上");
    clock.advance(1000);
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(editorText()).toBe("在火車上");
    online();
    await expect
      .poll(async () => (await onServer(notePath(NOTE)))?.text, { timeout: 5000 })
      .toBe("在火車上");
    expect((await filesOnServer()).filter((path) => path.includes("12-23"))).toEqual([NOTE]);
  });
});

describe("subfolders", () => {
  test.each([
    ["year", "日記/2026/2026-12-23.md"],
    ["month", "日記/2026/2026-12/2026-12-23.md"],
  ])("by %s: the note is made at %s, wherever the month's others are", async (subfolders, path) => {
    const vault = diary({ [SETTINGS]: settings({ folder: "日記", subfolders }) });
    const { clock, router } = await openAppOn(vault, DAY);
    await ready();
    await expect.element(hint()).toHaveTextContent(`還沒有這一天的筆記。開始寫，就會建立 ${path}`);
    await typeOn("早");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(path)).toBe("早");
    await expect.poll(() => addressOf(router)).toBe(`/n/${path}`);
    expect(vault.textOf("日記/2026-12-22.md")).toBe("昨天的\n");
  });

  test("of two notes for the day, the one where the rule puts it opens", async () => {
    const byRule = "日記/2026/2026-12-23.md";
    const { router } = await openAppOn(
      diary({
        [SETTINGS]: settings({ folder: "日記", subfolders: "year" }),
        [NOTE]: "舊的\n",
        [byRule]: "照規則的\n",
      }),
      DAY,
    );
    await expect.poll(editorText).toBe("照規則的");
    expect(addressOf(router)).toBe(`/n/${byRule}`);
  });
});

describe("the day's note made elsewhere meanwhile", () => {
  /** The copy with what was written here, named by the minute it was kept. */
  const COPY = "日記/2026-12-23（Kushi 衝突 12-23 09.00）.md";
  const ofTheDay = async (vault: MemoryVault) =>
    (await filesOf(vault)).filter((path) => path.includes("2026-12-23"));

  test.each([[NOTE], ["日記/別的/2026-12-23.md"]])(
    "at %s, before anything is written here, it is shown on coming back",
    async (there) => {
      const { vault, router } = await openAppOn(diary(), DAY);
      await ready();
      vault.writeOutside(there, "別的程式寫的\n");
      comeBack();
      await expect.poll(editorText).toBe("別的程式寫的");
      expect(addressOf(router)).toBe(`/n/${there}`);
      expect(await ofTheDay(vault)).toEqual([there]);
      expect(notices()).toBe("");
    },
  );

  test("before anything is written here, it is shown as the sync brings it", async () => {
    const { changeThere, router } = await openWithPhone(
      { [SETTINGS]: settings(), "日記/2026-12-22.md": "" },
      DAY,
      new Date(2026, 11, 23, 9, 0),
    );
    await ready();
    await changeThere(notePath(NOTE), () => "手機寫的\n");
    await expect.poll(editorText).toBe("手機寫的");
    expect(addressOf(router)).toBe(`/n/${NOTE}`);
    // It could be typed in as it was swapped, and still can.
    await expect.poll(() => document.activeElement).toBe(editor());
  });

  test("while something was written and taken back again, it is shown", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("a");
    vault.writeOutside(NOTE, "別的程式寫的\n");
    comeBack();
    await expect.element(sidebar().getByTitle("日記/2026-12-23", { exact: true })).toBeVisible();
    expect(editorText()).toBe("a");
    expect(addressOf(router)).toBe(DAY);
    await userEvent.keyboard("{Backspace}");
    clock.advance(1000);
    await expect.poll(editorText).toBe("別的程式寫的");
    expect(await ofTheDay(vault)).toEqual([NOTE]);
  });

  test.runIf(inChromium)("while composing, the editor stays; given up, it is shown", async () => {
    const { vault, router } = await openAppOn(diary(), DAY);
    await ready();
    const first = editor();
    await compose("ㄗㄠ");
    vault.writeOutside(NOTE, "別的程式寫的\n");
    comeBack();
    await expect.element(sidebar().getByTitle("日記/2026-12-23", { exact: true })).toBeVisible();
    expect(editor()).toBe(first);
    expect(addressOf(router)).toBe(DAY);
    await compose("");
    await expect.poll(editorText).toBe("別的程式寫的");
    expect(addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test.each([[NOTE], ["日記/別的/2026-12-23.md"]])(
    "at %s, with something written here: it stays there, and ours is in a conflict copy",
    async (there) => {
      const { vault, clock, router } = await openAppOn(diary(), DAY);
      await ready();
      await typeOn("這裡寫的");
      vault.writeOutside(there, "別的程式寫的\n");
      clock.advance(1000);
      await expect.poll(editorText).toBe("別的程式寫的");
      const copy = there.replace(".md", "（Kushi 衝突 12-23 09.00）.md");
      expect(vault.textOf(there)).toBe("別的程式寫的\n");
      expect(vault.textOf(copy)).toBe("這裡寫的");
      expect(await ofTheDay(vault)).toHaveLength(2);
      expect(addressOf(router)).toBe(`/n/${there}`);
      await moveTheMouse();
      await expect
        .poll(notices)
        .toContain(
          "「2026-12-23」在別的地方被改過，已載入新的版本。這裡的修改另存成「2026-12-23（Kushi 衝突 12-23 09.00）」。",
        );
    },
  );

  test.runIf(inChromium)(
    "found with the next word being composed: only then is the editor swapped, the word kept too",
    async () => {
      const { vault, clock } = await openAppOn(diary(), DAY);
      await ready();
      const first = editor();
      await typeOn("這裡");
      vault.writeOutside(NOTE, "別的程式寫的\n");
      await compose("ㄒ");
      clock.advance(1000);
      await expect.poll(() => vault.textOf(COPY)).toBe("這裡");
      expect(editor()).toBe(first);
      await cdp().send("Input.insertText", { text: "寫" });
      await expect.poll(editorText).toBe("別的程式寫的");
      expect(vault.textOf(COPY)).toBe("這裡寫");
    },
  );

  test("saying the same, there is no copy", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("一樣");
    vault.writeOutside(NOTE, "一樣");
    clock.advance(1000);
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    await typeOn("的");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一樣的");
    expect(await ofTheDay(vault)).toEqual([NOTE]);
    expect(notices()).toBe("");
  });

  test.each([
    ["different", "手機在離線時寫的", 2],
    ["the same", "電腦寫的", 1],
  ])("both written offline, %s: all of it is there after", async (_, there, files) => {
    const {
      clock,
      goOffline,
      comeBack: online,
      changeThere,
      onServer,
      filesOnServer,
      router,
    } = await openWithPhone(
      { [SETTINGS]: settings(), "日記/2026-12-22.md": "" },
      DAY,
      new Date(2026, 11, 23, 9, 0),
    );
    await ready();
    goOffline();
    await typeOn("電腦寫的");
    clock.advance(1000);
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    // The other device is back first.
    await changeThere(notePath(NOTE), () => there);
    online();
    const day = async () => (await filesOnServer()).filter((path) => path.includes("2026-12-23"));
    await expect.poll(day).toHaveLength(files);
    // As with any note changed there meanwhile, the open one shows it on coming back.
    comeBack();
    await expect.poll(editorText).toBe(there);
    const texts = await Promise.all(
      (await day()).map(async (path) => (await onServer(notePath(path)))?.text),
    );
    expect(texts).toHaveLength(files);
    expect(new Set(texts)).toEqual(new Set([there, "電腦寫的"]));
    expect((await onServer(notePath(NOTE)))?.text).toBe(there);
  });

  test("on a server's vault, with something written here: both are kept", async () => {
    const { clock, changeThere, onServer } = await openWithPhone(
      { [SETTINGS]: settings(), "日記/2026-12-22.md": "" },
      DAY,
      new Date(2026, 11, 23, 9, 0),
    );
    await ready();
    await typeOn("電腦寫的");
    await changeThere(notePath(NOTE), () => "手機寫的");
    clock.advance(1000);
    await expect.poll(editorText).toBe("手機寫的");
    await expect
      .poll(async () => (await onServer(notePath(COPY)))?.text, { timeout: 5000 })
      .toBe("電腦寫的");
    expect((await onServer(notePath(NOTE)))?.text).toBe("手機寫的");
  });
});

describe("leaving with the note not made yet", () => {
  /** Has the vault's next `createNote` wait until the function given back is called. */
  const holdCreate = (vault: MemoryVault) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { createNote } = vault;
    const create = vi.spyOn(vault, "createNote").mockImplementationOnce(async (...args) => {
      await held;
      return createNote(...args);
    });
    return { release: () => release(), create };
  };

  test("while it is being made, more typed meanwhile: all of it is there, once", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    const { release, create } = holdCreate(vault);
    await typeOn("一");
    clock.advance(1000);
    await expect.poll(() => create.mock.calls.length).toBe(1);
    await typeOn("二");
    await router.navigate({ to: "/tasks" });
    await userEvent.click(entry());
    // Not an empty day while the note is on its way.
    await new Promise((resolve) => setTimeout(resolve, 100));
    await expect.element(hint()).not.toBeInTheDocument();
    release();
    await expect.poll(editorText).toBe("一二");
    await expect.poll(() => vault.textOf(NOTE)).toBe("一二");
    expect((await filesOf(vault)).filter((path) => path.includes("12-23"))).toEqual([NOTE]);
  });

  test("on the way to another page as it is made, the person is not taken back", async () => {
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("早");
    // The other page is not on screen yet: its code is still loading.
    let arrive: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const { component } = router.routesById["/settings"].options;
    const { preload } = component ?? panic("no component");
    Object.assign(component ?? {}, { preload: () => blocked });
    void router.navigate({ to: "/settings" });
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早");
    await new Promise((resolve) => setTimeout(resolve, 100));
    arrive();
    await expect.element(page.getByRole("heading", { name: "設定", level: 1 })).toBeVisible();
    expect(addressOf(router)).toBe("/settings");
    Object.assign(component ?? {}, { preload });
  });

  test("what was written goes to the folder set by the time it can be made", async () => {
    const { vault, clock, router } = await openAppOn(diary({ "日誌/a.md": "" }), DAY);
    await ready();
    vault.failWrites(true);
    await typeOn("別弄丟");
    clock.advance(1000);
    await expect.poll(notices).toContain("沒有存進去。");
    await router.navigate({ to: "/tasks" });
    vault.writeOutside(SETTINGS, settings({ folder: "日誌" }));
    comeBack();
    await userEvent.click(entry());
    await expect.poll(editorText).toBe("別弄丟");
    await expect.element(hint()).toMatchTextContent(/日誌\/2026-12-23\.md$/);
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    const there = "日誌/2026-12-23.md";
    await expect.poll(() => vault.textOf(there)).toBe("別弄丟");
    expect(vault.textOf(NOTE)).toBeUndefined();
    await expect.poll(() => addressOf(router)).toBe(`/n/${there}`);
    await expect.poll(notices).toBe("");
  });

  test("and the day's note made elsewhere since: both are kept", async () => {
    const there = "日記/舊/2026-12-23.md";
    const { vault, clock, router } = await openAppOn(diary(), DAY);
    await ready();
    vault.failWrites(true);
    await typeOn("別弄丟");
    clock.advance(1000);
    await expect.poll(notices).toContain("沒有存進去。");
    await router.navigate({ to: "/tasks" });
    vault.writeOutside(there, "別的程式寫的\n");
    comeBack();
    await userEvent.click(entry());
    await expect.poll(editorText).toBe("別弄丟");
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(editorText).toBe("別的程式寫的");
    expect(vault.textOf(there)).toBe("別的程式寫的\n");
    expect(vault.textOf("日記/舊/2026-12-23（Kushi 衝突 12-23 09.00）.md")).toBe("別弄丟");
    expect(vault.textOf(NOTE)).toBeUndefined();
  });
});

test("listing the vault after the note is made holds nothing up", async () => {
  const { vault, clock } = await openAppOn(diary(), DAY);
  await ready();
  await typeOn("一");
  const { createNote, listTree } = vault;
  const listing = vi.spyOn(vault, "listTree");
  vi.spyOn(vault, "createNote").mockImplementationOnce(async (...args) => {
    const made = await createNote(...args);
    listing.mockImplementationOnce(() => new Promise(() => undefined));
    return made;
  });
  clock.advance(1000);
  await expect.poll(() => vault.textOf(NOTE)).toBe("一");
  await typeOn("二");
  clock.advance(1000);
  await expect.poll(() => vault.textOf(NOTE)).toBe("一二");
  listing.mockImplementation(listTree);
});

test("over the server's size limit, it says so as for any note, and is made once cut down", async () => {
  // Small, so a few characters go over: a note of 30 bytes at most.
  const limits = { attachment: 1_000, note: 30, unhashedUpload: 1_000 };
  const server = createMemoryServerVault(
    { files: { [SETTINGS]: settings(), "日記/2026-12-22.md": "" } },
    { limits },
  );
  const clock = createManualClock(new Date(2026, 11, 23, 9, 0));
  const { router } = await renderApp(
    DAY,
    fakeVaultSource({ start: { _tag: "Ready", ...kushiServerAdapter("日記本", server) } }),
    { clock },
  );
  await ready();
  await typeOn("a".repeat(31));
  clock.advance(1000);
  await expect.poll(notices).toContain("超過 30 B 的上限，沒有存進去。");
  expect(addressOf(router)).toBe(DAY);
  // Left and come back to, it is there to be cut down.
  await router.navigate({ to: "/tasks" });
  await userEvent.click(entry());
  await expect.poll(editorText).toBe("a".repeat(31));
  await userEvent.click(page.elementLocator(editor()));
  await userEvent.keyboard("{End}{Backspace}");
  clock.advance(1000);
  await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  await expect.poll(notices).toBe("");
});
