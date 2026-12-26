// A note, or a folder, renamed while a note it moves is being written in: the
// editors stay, with the word being composed, the caret, what is scrolled to
// and the undo history, and the focus stays with whoever writes.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  clickAtEnd,
  clickBeside,
  editorAt,
  linesIn,
  panes,
  renameRow,
  shown,
  splitRight,
  treeRow,
  withGates,
} from "./panes-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import { runInPalette, showFileTreeIn, unmountApps } from "./testing.tsx";
import { diary, SETTINGS, settings } from "./today-testing.ts";

beforeEach(() => showFileTreeIn("筆記庫", "日記本"));
afterEach(unmountApps);

const undo = "{ControlOrMeta>}z{/ControlOrMeta}";
const compose = (text: string) =>
  cdp().send("Input.imeSetComposition", {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });
const commit = (text: string) => cdp().send("Input.insertText", { text });

const open = async (files: Readonly<Record<string, string>>, path: string) => {
  const vault = createMemoryVault({ name: "筆記庫", files });
  const gates = withGates(vault);
  const app = await openAppOn(gates.gated, path);
  await expect.poll(() => linesIn(0).length > 0).toBe(true);
  return { ...app, ...gates, vault };
};
const nameAt = (index: number) =>
  panes()[index]?.querySelector<HTMLElement>(".note-name-field") ?? panic("no name");
/** Renames the note in the pane at `index` by its name there, with Enter. */
const renameIn = async (index: number, name: string) => {
  await userEvent.click(nameAt(index));
  await userEvent.keyboard(`{ControlOrMeta>}a{/ControlOrMeta}${name}{Enter}`);
};

describe("a rename under way", () => {
  test.runIf(inChromium)(
    "in one pane, leaves the word composed in the other, and the focus with it",
    async () => {
      const { vault, clock, hold, held, release } = await open({ "甲.md": "我想" }, "/n/甲.md");
      await splitRight();
      const [left, right] = [editorAt(0), editorAt(1)];
      hold("moveFile");
      await renameIn(0, "甲二");
      await expect.poll(() => held("moveFile")).toBe(1);
      await clickAtEnd(1, 0);
      await compose("ㄓㄨˋ");
      release("moveFile");
      await expect.poll(shown).toEqual(["甲二", "「甲二」"]);
      expect(linesIn(1)).toEqual(["我想ㄓㄨˋ"]);
      expect(document.activeElement).toBe(right);
      await commit("注");
      await userEvent.keyboard("音");
      await expect.poll(() => linesIn(0)).toEqual(["我想注音"]);
      expect([editorAt(0), editorAt(1)]).toEqual([left, right]);
      clock.advance(2000);
      await expect.poll(() => vault.textOf("甲二.md")).toBe("我想注音");
      expect(vault.textOf("甲.md")).toBeUndefined();
      expect(nameAt(0).textContent).toBe("甲二");
    },
  );

  test("in one pane, keeps what is typed in the same one, where it is typed", async () => {
    const { vault, clock, hold, held, release } = await open({ "甲.md": "一" }, "/n/甲.md");
    hold("moveFile");
    await renameIn(0, "甲二");
    await expect.poll(() => held("moveFile")).toBe(1);
    await clickAtEnd(0, 0);
    await userEvent.keyboard("二");
    release("moveFile");
    await expect.poll(shown).toEqual(["「甲二」"]);
    await userEvent.keyboard("三");
    expect(linesIn(0)).toEqual(["一二三"]);
    await userEvent.keyboard(undo);
    expect(linesIn(0)).toEqual(["一"]);
    clock.advance(2000);
    await expect.poll(() => vault.textOf("甲二.md")).toBe("一");
    // And again: its name is another's by now.
    await renameIn(0, "甲三");
    await expect.poll(shown).toEqual(["「甲三」"]);
    await expect.poll(() => document.activeElement).toBe(editorAt(0));
    expect(vault.textOf("甲三.md")).toBe("一");
  });

  test.runIf(inChromium)("of its folder leaves the word composed in it", async () => {
    const files = { "專案/甲.md": "我想", "乙.md": "乙" };
    const { vault, clock, hold, held, release } = await open(files, "/n/專案/甲.md");
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    hold("moveFile");
    await renameRow("專案", "封存");
    await expect.poll(() => held("moveFile")).toBe(1);
    await clickAtEnd(0, 0);
    await compose("ㄓㄨˋ");
    const editor = editorAt(0);
    release("moveFile");
    await expect.poll(() => vault.textOf("封存/甲.md")).toBe("我想");
    await expect.element(treeRow("封存")).toBeVisible();
    expect(linesIn(0)).toEqual(["我想ㄓㄨˋ"]);
    await commit("注");
    await expect.poll(() => linesIn(0)).toEqual(["我想注"]);
    expect(editorAt(0)).toBe(editor);
    clock.advance(2000);
    await expect.poll(() => vault.textOf("封存/甲.md")).toBe("我想注");
    expect(vault.textOf("專案/甲.md")).toBeUndefined();
  });

  test("leaves a long note where it is scrolled to", async () => {
    const text = Array.from({ length: 80 }, (_, line) => `第 ${line} 段`).join("\n");
    await open({ "甲.md": text }, "/n/甲.md");
    const pane = panes()[0] ?? panic("no pane");
    pane.scrollTop = 900;
    await renameRow("甲", "甲二.md");
    await expect.poll(shown).toEqual(["「甲二」"]);
    await expect.poll(() => nameAt(0).textContent).toBe("甲二");
    expect(pane.scrollTop).toBe(900);
  });
});

describe("a day's note", () => {
  const DAY = "/day/2026-12-23";
  const NOTE = "日記/2026-12-23.md";
  const filesOf = (vault: MemoryVault) =>
    ["日記/2026-12-23.md", "別處/2026-12-23.md", "日記/那天.md"].filter(
      (path) => vault.textOf(path) !== undefined,
    );

  test("made on its page and renamed goes on in the same editor, as any other note", async () => {
    const vault = diary();
    const { clock } = await openAppOn(vault, DAY);
    await expect.poll(() => linesIn(0)).toEqual([""]);
    await userEvent.click(editorAt(0));
    await userEvent.keyboard("寫");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("寫");
    const editor = editorAt(0);
    await expect
      .poll(() => panes()[0]?.querySelector(".note-name-field")?.textContent)
      .toBe("2026-12-23");
    await renameIn(0, "那天");
    await expect.poll(shown).toEqual(["「那天」"]);
    await expect.poll(() => document.activeElement).toBe(editor);
    // No daily note any more: no tasks of the day above it, no way to the days beside.
    await expect.poll(() => document.querySelector(".day-nav, .daily-tasks")).toBeNull();
    await userEvent.keyboard("{End}好");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("日記/那天.md")).toBe("寫好");
    expect(filesOf(vault)).toEqual(["日記/那天.md"]);
  });

  test("written in one pane, and opened in another once its folder is set to another, is one", async () => {
    const vault = diary({ "別處/隨便.md": "" });
    const { clock } = await openAppOn(vault, DAY);
    await expect.poll(() => linesIn(0)).toEqual([""]);
    await userEvent.click(editorAt(0));
    await userEvent.keyboard("寫");
    vault.writeOutside(SETTINGS, settings({ folder: "別處" }));
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => panes()[0]?.textContent).toMatch(/還沒有這一天的筆記。.*別處/u);
    // Not saved as the other one opens.
    vault.failWrites(true);
    await runInPalette("向右分割");
    await expect.poll(() => linesIn(1)).toEqual(["寫"]);
    await clickAtEnd(1, 0);
    await userEvent.keyboard("好");
    expect(linesIn(0)).toEqual(["寫好"]);
    vault.failWrites(false);
    clock.advance(1000);
    await expect.poll(() => vault.textOf("別處/2026-12-23.md")).toBe("寫好");
    clock.advance(5000);
    expect(filesOf(vault)).toEqual(["別處/2026-12-23.md"]);
    expect(linesIn(0)).toEqual(["寫好"]);
    expect(linesIn(1)).toEqual(["寫好"]);
  });
});
