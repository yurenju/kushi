// 今天: the day's tasks and its daily note, made only once something is written.
import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { filesIn } from "@kushi/core/core/vault/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
import { openAppOn, storedTask, tasksFileText, taskTitles, vaultOf } from "./tasks/testing.ts";
import {
  addressOf,
  asksToConfirmLeaving,
  paletteRows,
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

const filesOf = async (vault: MemoryVault) => {
  const listed = await vault.listTree();
  return listed._tag === "Ok"
    ? filesIn(listed.value).map(({ path }) => path)
    : panic("the vault does not list");
};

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
/** The text there is with what is typed next put in at the caret: where it is, without saying so. */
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
    const vault = diary();
    const before = await filesOf(vault);
    const { clock, router } = await openAppOn(vault, DAY);
    await ready();
    // Written and taken back again: there is still nothing in it.
    await userEvent.keyboard("a{Backspace}");
    clock.advance(5000);
    await router.navigate({ to: "/tasks" });
    await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
    expect(await filesOf(vault)).toEqual(before);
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

  test("starting Kushi does not go there by itself", async () => {
    const { router } = await openAppOn(diary(), "/n/%E6%83%B3%E6%B3%95.md");
    await expect.poll(editorText).toContain("想法");
    expect(addressOf(router)).toBe("/n/想法.md");
  });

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
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(editorText).not.toBe("早，安");
    // It is a note like any other now.
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "這篇筆記的選單" })).toBeInTheDocument();
    await expect.element(sidebar().getByTitle("日記/2026-12-23", { exact: true })).toBeVisible();
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/tasks");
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
    const { clock, router, goOffline, comeBack, onServer, filesOnServer } = await openWithPhone(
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
    comeBack();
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
