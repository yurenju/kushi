// The same note in several panes (窗格): one text, one undo history and one
// saving, a caret, folds and scrolling of each pane's own (NoteText in
// docs/design-system.md).
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  clickAtEnd,
  clickBeside,
  clickLine,
  editorAt,
  lineIn,
  linesIn,
  panes,
  renameRow,
  shown,
  splitRight,
  treeRow,
  withGates,
} from "./panes-testing.ts";
import { moveTheMouse } from "./today-testing.ts";
import { clickLineBox, openAppOn } from "./tasks/testing.ts";
import {
  addressOf,
  openCommandPalette,
  openVaultOf,
  paletteRows,
  runInPalette,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { commit, compose, frame } from "./typing-testing.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const vaultWith = (files: Readonly<Record<string, string>>) =>
  createMemoryVault({ name: "筆記庫", files });
const notices = () => textsOf(".notice-text, .notice");
const closeButton = (index: number) =>
  panes()[index]?.querySelector('[aria-label="關閉這一格"]') ?? panic(`no ✕ in pane ${index}`);
const undo = "{ControlOrMeta>}z{/ControlOrMeta}";
const redo = "{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}";

/** Opens a note of `text` in two panes, the right one in use; `甲.md` unless told otherwise. */
const openTwice = async (text: string, files: Readonly<Record<string, string>> = {}) => {
  showFileTreeIn("筆記庫");
  const vault = vaultWith({ "甲.md": text, ...files });
  const gates = withGates(vault);
  const app = await openAppOn(gates.gated, "/n/甲.md");
  await expect.poll(() => linesIn(0).length > 0).toBe(true);
  await splitRight();
  return { ...app, ...gates, vault };
};

const LONG = Array.from({ length: 80 }, (_, line) => `第 ${line} 段，寫了一些字。`).join("\n");

describe("向右分割", () => {
  test("in the note's ⋯ opens it on the right, in use, from where it was scrolled to", async () => {
    await openAppOn(vaultWith({ "甲.md": LONG }), "/n/甲.md");
    await expect.poll(() => linesIn(0).length).toBe(80);
    const scroller = panes()[0] ?? panic("no pane");
    scroller.scrollTop = 1500;
    const inSight = (index: number) => {
      const bar = panes()[index]?.querySelector(".top-bar")?.getBoundingClientRect().bottom ?? 0;
      return linesIn(index).findIndex(
        (_, line) => lineIn(index, line).getBoundingClientRect().bottom > bar,
      );
    };
    const first = inSight(0);
    expect(first).toBeGreaterThan(10);
    await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "向右分割" }));
    await expect.poll(shown).toEqual(["甲", "「甲」"]);
    await expect.poll(() => linesIn(1).length).toBe(80);
    await expect.poll(() => inSight(1)).toBe(first);
    expect(inSight(0)).toBe(first);
  });

  test("without room for one more it is off, and says why", async () => {
    await openTwice("字");
    await splitRight();
    expect(shown()).toEqual(["甲", "甲", "「甲」"]);
    await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }).last());
    const item = page.getByRole("menuitem", { name: "向右分割" });
    await expect.element(item).toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByText("視窗不夠寬，放不下再多一格。").last()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    // The palette leaves out what cannot run.
    await openCommandPalette();
    await userEvent.keyboard("向右");
    await expect.poll(paletteRows).toEqual([]);
  });
});

describe("typing in one", () => {
  test("shows in the other at once, whose caret and what is in sight stay", async () => {
    const { vault, clock } = await openTwice(LONG);
    const left = panes()[0] ?? panic("no pane");
    left.scrollTop = 1200;
    await clickLine(0, 40);
    const top = () => lineIn(0, linesIn(0).indexOf("第 40 段，寫了一些字。")).offsetTop;
    const inSight = () => top() - left.scrollTop;
    const before = inSight();
    await clickAtEnd(1, 0);
    await userEvent.keyboard("新{Enter}多一段{Enter}再一段");
    expect(linesIn(0).slice(0, 3)).toEqual(["第 0 段，寫了一些字。新", "多一段", "再一段"]);
    expect(Math.abs(inSight() - before)).toBeLessThan(1);
    // Back in the first one with the keyboard alone, the caret is where it was: on its line, two further down now.
    editorAt(0).focus();
    await userEvent.keyboard("{End}尾");
    await expect.poll(() => linesIn(1)[42]).toBe("第 40 段，寫了一些字。尾");
    clock.advance(2000);
    await expect.poll(() => vault.textOf("甲.md")).toContain("第 40 段，寫了一些字。尾\n");
  });

  test("and in the other by turns, saving meanwhile, is one note: no copy of it is made", async () => {
    const { vault, clock } = await openTwice("左\n右");
    const written = ["左", "右"];
    const saved = () => expect.poll(() => vault.textOf("甲.md")).toBe(written.join("\n"));
    for (const [index, typed] of ["一", "二", "三", "四", "五", "六"].entries()) {
      const pane = index % 2;
      await clickAtEnd(pane, pane);
      await userEvent.keyboard(typed);
      written[pane] += typed;
      clock.advance(1000);
      if (index % 3 === 0) await saved();
    }
    clock.advance(2000);
    await saved();
    expect(linesIn(0)).toEqual(written);
    expect(linesIn(1)).toEqual(written);
    const listed = await vault.listTree();
    expect(JSON.stringify(listed)).not.toContain("衝突");
    expect(notices()).toEqual([]);
  });

  test("undo and redo go through both in the order written, whichever pane they are pressed in", async () => {
    await openTwice("左\n右");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("一");
    await clickAtEnd(1, 1);
    await userEvent.keyboard("二");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("三");
    await clickLine(1, 1);
    await userEvent.keyboard(undo);
    expect(linesIn(0)).toEqual(["左一", "右二"]);
    await userEvent.keyboard(undo);
    expect(linesIn(0)).toEqual(["左一", "右"]);
    await clickLine(0, 1);
    await userEvent.keyboard(undo);
    expect(linesIn(1)).toEqual(["左", "右"]);
    await userEvent.keyboard(`${redo}${redo}${redo}`);
    expect(linesIn(0)).toEqual(["左一三", "右二"]);
    expect(linesIn(1)).toEqual(["左一三", "右二"]);
  });

  test("folds are each pane's own", async () => {
    await openTwice("前\n> [!note]+ 標題\n> 內容");
    const chevron = lineIn(0, 1).parentElement?.querySelector(":scope > button");
    await userEvent.click(chevron ?? panic("no chevron"));
    await expect.poll(() => lineIn(0, 2).checkVisibility()).toBe(false);
    await clickAtEnd(1, 0);
    await userEvent.keyboard("{Enter}多");
    expect(lineIn(0, 3).checkVisibility()).toBe(false);
    expect(lineIn(1, 3).checkVisibility()).toBe(true);
  });

  test("a box checked in one is checked in both", async () => {
    const { vault, clock } = await openTwice("- [ ] 買票\n- [ ] 訂房");
    await clickLineBox(lineIn(0, 1));
    await expect.poll(() => linesIn(1)).toEqual(["- [ ] 買票", "- [x] 訂房"]);
    clock.advance(2000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("- [ ] 買票\n- [x] 訂房");
  });
});

describe.runIf(inChromium)("composing in one", () => {
  test("shows in the other once the word is picked, and is saved once", async () => {
    const { vault, clock } = await openTwice("我想\n下一行");
    await clickAtEnd(1, 0);
    await compose("ㄓㄨˋ");
    await compose("注音");
    expect(linesIn(0)).toEqual(["我想", "下一行"]);
    clock.advance(5000);
    await commit("注音");
    await expect.poll(() => linesIn(0)).toEqual(["我想注音", "下一行"]);
    clock.advance(2000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("我想注音\n下一行");
  });

  test("is not broken off by a version made outside, which waits until it ends", async () => {
    const { vault, clock, hold, held, release, asked } = await openTwice("我想\n下一行");
    await clickAtEnd(1, 0);
    await compose("ㄓㄨˋ");
    vault.writeOutside("甲.md", "我想\n別處改的");
    hold("readNote");
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => held("readNote")).toBeGreaterThan(0);
    release("readNote");
    // Read by now, and nothing made of it.
    await frame();
    expect(linesIn(1)).toEqual(["我想ㄓㄨˋ", "下一行"]);
    expect(linesIn(0)).toEqual(["我想", "下一行"]);
    // Given up, nothing was typed: both have the version made outside.
    await compose("");
    await expect.poll(() => linesIn(1)).toEqual(["我想", "別處改的"]);
    expect(linesIn(0)).toEqual(["我想", "別處改的"]);
    clock.advance(2000);
    await frame();
    expect(asked("writeNote")).toBe(0);
    expect(vault.textOf("甲.md")).toBe("我想\n別處改的");
    expect(notices()).toEqual([]);
  });

  test("and a link rewritten after it are both in both", async () => {
    const { vault, clock } = await openTwice("我想\n[[乙]]", { "乙.md": "乙\n" });
    await clickAtEnd(1, 0);
    await compose("ㄓㄨˋ");
    await commit("注");
    await expect.poll(() => linesIn(0)[0]).toBe("我想注");
    await renameRow("乙", "丙");
    await expect.poll(() => linesIn(0)).toEqual(["我想注", "[[丙]]"]);
    expect(linesIn(1)).toEqual(["我想注", "[[丙]]"]);
    clock.advance(2000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("我想注\n[[丙]]");
  });
});

describe("what comes from outside is the same in both, said once", () => {
  test("a version with nothing typed here takes the text's place, each caret staying on its line", async () => {
    const { vault } = await openTwice("一\n二\n三");
    await clickAtEnd(1, 2);
    vault.writeOutside("甲.md", "加的\n一\n二\n三");
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => linesIn(0)).toEqual(["加的", "一", "二", "三"]);
    expect(linesIn(1)).toEqual(["加的", "一", "二", "三"]);
    await userEvent.keyboard("尾");
    expect(linesIn(0).at(-1)).toBe("三尾");
  });

  test("one that meets what was typed: both show it, with one copy and one notice", async () => {
    const { vault, clock } = await openTwice("原本的");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("左");
    await clickAtEnd(1, 0);
    await userEvent.keyboard("右");
    vault.writeOutside("甲.md", "外面的");
    clock.advance(1000);
    await expect.poll(() => linesIn(0)).toEqual(["外面的"]);
    expect(linesIn(1)).toEqual(["外面的"]);
    await moveTheMouse();
    await expect.poll(() => document.querySelectorAll(".notice").length).toBe(1);
    const tree = JSON.stringify(await vault.listTree());
    expect(tree.match(/甲（Kushi 衝突[^"/]*"/gu)?.length).toBeGreaterThan(0);
    const copies = new Set(tree.match(/甲（Kushi 衝突[^"/]*\.md/gu));
    expect(copies.size).toBe(1);
    expect(vault.textOf([...copies][0] ?? "")).toBe("原本的左右");
  });

  test("a write that fails is said once, and tried again for both", async () => {
    const { vault, clock } = await openTwice("字");
    vault.failWrites(true);
    await clickAtEnd(0, 0);
    await userEvent.keyboard("左");
    clock.advance(1000);
    await clickAtEnd(1, 0);
    await userEvent.keyboard("右");
    clock.advance(1000);
    await expect.poll(() => document.querySelectorAll(".notice").length).toBe(1);
    expect(linesIn(0)).toEqual(["字左右"]);
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(() => vault.textOf("甲.md")).toBe("字左右");
    await expect.poll(() => document.querySelectorAll(".notice").length).toBe(0);
  });

  test("a file gone: 存回原處 has both go on, 關閉 empties both", async () => {
    const { vault, clock, asked } = await openTwice("字");
    const goneMeanwhile = async (typed: string) => {
      vault.deleteOutside("甲.md");
      await clickAtEnd(0, 0);
      await userEvent.keyboard(typed);
      clock.advance(1000);
      await expect.poll(() => document.querySelectorAll(".notice").length).toBe(1);
      expect(linesIn(1)).toEqual(linesIn(0));
    };
    await goneMeanwhile("一");
    // One more pane on it has what the others have, not 找不到筆記.
    await splitRight();
    await expect.poll(() => linesIn(2)).toEqual(["字一"]);
    await userEvent.click(page.getByRole("button", { name: "存回原處" }));
    await expect.poll(() => vault.textOf("甲.md")).toBe("字一");
    await clickAtEnd(1, 0);
    await userEvent.keyboard("二");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("字一二");
    await goneMeanwhile("三");
    await userEvent.click(page.getByRole("button", { name: "關閉", exact: true }));
    await expect.poll(() => document.querySelectorAll(".kushi-editor-text").length).toBe(0);
    expect(panes()).toHaveLength(3);
    const written = asked("writeNote");
    clock.advance(5000);
    await frame();
    expect(asked("writeNote")).toBe(written);
    expect(vault.textOf("甲.md")).toBeUndefined();
  });
});

test("closing one leaves the other as it was; the note is left, and written, with the last", async () => {
  const { vault, clock, asked } = await openTwice("字", { "乙.md": "乙的字" });
  await clickAtEnd(1, 0);
  await userEvent.keyboard("右");
  await moveTheMouse();
  await userEvent.click(closeButton(1));
  await expect.poll(shown).toEqual(["「甲」"]);
  await frame();
  // Not left yet: it is saved as any note typed in.
  expect(asked("writeNote")).toBe(0);
  expect(vault.textOf("甲.md")).toBe("字");
  await clickAtEnd(0, 0);
  await userEvent.keyboard("左");
  await userEvent.keyboard(undo);
  expect(linesIn(0)).toEqual(["字右"]);
  await userEvent.keyboard(undo);
  expect(linesIn(0)).toEqual(["字"]);
  await userEvent.keyboard(redo);
  await userEvent.click(treeRow("乙"));
  await expect.poll(() => vault.textOf("甲.md")).toBe("字右");
  clock.advance(1000);
  await expect.poll(() => linesIn(0)).toEqual(["乙的字"]);
});

test("the note opened in one more pane has what is typed and not written yet", async () => {
  const { vault } = await openTwice("字", { "乙.md": "乙的字" });
  await userEvent.click(treeRow("乙"));
  await expect.poll(() => linesIn(1)).toEqual(["乙的字"]);
  vault.failWrites(true);
  await clickAtEnd(0, 0);
  await userEvent.keyboard("沒存的");
  await clickBeside(treeRow("甲"));
  await expect.poll(shown).toEqual(["甲", "「甲」", "乙"]);
  // The sidebar has it as the one open now, not as one beside it too.
  expect(treeRow("甲").element()).toHaveAttribute("aria-current", "page");
  expect(treeRow("甲").element()).not.toHaveAttribute("data-open-beside");
  await expect.poll(() => linesIn(1)).toEqual(["字沒存的"]);
});

test("renamed from one, both go on at the new name, and links to it elsewhere follow", async () => {
  const { vault, clock } = await openTwice("字", { "乙.md": "見[[甲]]" });
  const name = () => panes()[0]?.querySelector<HTMLElement>(".note-name") ?? panic("no name");
  await userEvent.click(name());
  await userEvent.keyboard("{End}二{Enter}");
  await expect.poll(shown).toEqual(["「甲二」", "甲二"]);
  await expect.poll(() => vault.textOf("乙.md")).toBe("見[[甲二]]");
  // The caret goes to the text of the pane it was renamed in.
  await expect.poll(() => document.activeElement).toBe(editorAt(0));
  await userEvent.keyboard("新");
  await expect.poll(() => linesIn(1)).toEqual(["新字"]);
  clock.advance(1000);
  await expect.poll(() => vault.textOf("甲二.md")).toBe("新字");
  expect(vault.textOf("甲.md")).toBeUndefined();
  await runInPalette("改名");
  await expect.poll(() => name().contains(document.activeElement)).toBe(true);
});

test("deleted, it is gone from both", async () => {
  const { vault, clock, asked } = await openTwice("字");
  await clickAtEnd(0, 0);
  await userEvent.keyboard("左");
  await runInPalette("刪除");
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除" }));
  await expect.poll(() => document.querySelectorAll(".kushi-editor-text").length).toBe(0);
  expect(panes()).toHaveLength(2);
  const written = asked("writeNote");
  clock.advance(5000);
  await frame();
  expect(asked("writeNote")).toBe(written);
  expect(vault.textOf("甲.md")).toBeUndefined();
});

describe("in the phone layout, a note a hidden pane has too", () => {
  const openHidden = async () => {
    showFileTreeIn("筆記庫");
    const { router, vault } = await openVaultOf(["甲.md", "乙.md"], "/n/甲.md");
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    return { router, vault };
  };

  test("chosen in the list opens as any other, and back goes to the list", async () => {
    const { router } = await openHidden();
    await showOnPhone();
    await expect.poll(shown).toEqual(["「乙」"]);
    await userEvent.click(page.getByRole("button", { name: "回到清單" }));
    await expect.poll(() => addressOf(router)).toBe("/");
    await userEvent.click(page.getByRole("link", { name: /甲/u }).first());
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
    await expect.poll(() => linesIn(0)).toEqual(["原本的", ""]);
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/");
    router.history.forward();
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
    await showOnComputer();
    await expect.poll(shown).toEqual(["甲", "「甲」"]);
  });

  test("opened by a link goes back to the note with the link", async () => {
    const { router, vault } = await openHidden();
    vault.writeOutside("乙.md", "見[[甲]]");
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => linesIn(1)).toEqual(["見[[甲]]"]);
    await showOnPhone();
    await expect.poll(shown).toEqual(["「乙」"]);
    await userEvent.click(panes()[0]?.querySelector(".kushi-link") ?? panic("no link"), {
      modifiers: ["ControlOrMeta"],
    });
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
    await expect.poll(() => linesIn(0)).toEqual(["原本的", ""]);
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
    await expect.poll(() => linesIn(0)).toEqual(["見[[甲]]"]);
  });
});
