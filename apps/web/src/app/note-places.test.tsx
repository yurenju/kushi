// Back at a note (記得位置): the caret and what was in sight are where they
// were, and its edits can still be undone, unless its file is another by then.
import { createBrowserHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { parseNotePlaces } from "@kushi/core/core/note-places/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { deleteEntry } from "./delete-testing.ts";
import {
  clickAtEnd,
  clickBeside,
  editorAt,
  editorIn,
  forAWhile,
  lineIn,
  linesIn,
  panes,
  renameRow,
  shown,
  splitRight,
  treeRow,
} from "./panes-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import {
  comeBack,
  pageScroller,
  renderApp,
  showFileTreeIn,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";
import { frame, scrollTo } from "./typing-testing.ts";

beforeEach(() => showFileTreeIn("筆記庫"));
afterEach(unmountApps);

const LONG = Array.from({ length: 150 }, (_, index) => `第 ${index + 1} 行`);
const FILES = { "甲.md": LONG.join("\n"), "乙.md": "乙的內容", "丙.md": LONG.join("\n") };

const vaultOf = (files: Readonly<Record<string, string>> = FILES) =>
  createMemoryVault({ name: "筆記庫", files });

const undo = () => userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");

/** The first line wholly in sight in the pane at `index`, by what it says, and how far below the top bar. */
const topLine = (index = 0) => {
  const pane = panes()[index] ?? panic("no such pane");
  const top = pane.querySelector(".top-bar")?.getBoundingClientRect().bottom ?? 0;
  const line = Array.from(pane.querySelectorAll(".kushi-line")).find(
    (each) => each.getBoundingClientRect().top >= top,
  );
  return { says: line?.textContent, below: (line?.getBoundingClientRect().top ?? 0) - top };
};
const isAt = (then: ReturnType<typeof topLine>, index = 0) => {
  const now = topLine(index);
  return now.says === then.says && Math.abs(now.below - then.below) < 2;
};

/** Types `text` at the caret, wherever that was left: the focus alone comes back to the editor. */
const typeAtCaret = async (text: string, index = 0) => {
  editorAt(index).focus({ preventScroll: true });
  await userEvent.keyboard(text);
};

/** Puts the caret at the end of line `line` of the note in use, and scrolls on so that it is out of sight. */
const leaveAt = async (line: number, scrollTop: number) => {
  await clickAtEnd(0, line);
  await scrollTo(pageScroller(), scrollTop);
};

const openRow = async (name: string) => {
  await userEvent.click(treeRow(name));
  await expect.poll(() => shown().includes(`「${name}」`)).toBe(true);
  await expect.poll(() => linesIn(0).length).toBeGreaterThan(0);
};

describe("back at a note", () => {
  test("the caret and what was in sight are where they were, and the focus stays where it is", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await leaveAt(4, 1800);
    const then = topLine();
    expect(then.says).not.toBe("第 1 行");
    await openRow("乙");
    expect(pageScroller().scrollTop).toBe(0);
    await openRow("甲");
    await expect.poll(() => isAt(then)).toBe(true);
    await forAWhile();
    expect(isAt(then)).toBe(true);
    expect(editorAt(0).contains(document.activeElement)).toBe(false);
    await typeAtCaret("X");
    expect(linesIn(0)[4]).toBe("第 5 行X");
  });

  test("back in the history it is too, and another note begins at its top", async () => {
    const { router } = await openAppOn(vaultOf(), "/n/甲.md");
    await leaveAt(4, 1800);
    const then = topLine();
    await openRow("丙");
    expect(pageScroller().scrollTop).toBe(0);
    router.history.back();
    await expect.poll(shown).toEqual(["「甲」"]);
    await expect.poll(() => isAt(then)).toBe(true);
  });

  test("on a phone, where the window scrolls, it is too", async () => {
    await showOnPhone();
    const { router } = await openAppOn(vaultOf(), "/");
    const row = (name: string) => page.getByRole("link", { name: new RegExp(`^${name} `, "u") });
    await userEvent.click(row("甲"));
    await expect.poll(() => linesIn(0).length).toBe(LONG.length);
    await leaveAt(4, 2500);
    const then = topLine();
    router.history.back();
    await expect.element(row("乙")).toBeVisible();
    await userEvent.click(row("乙"));
    await expect.poll(() => linesIn(0)).toEqual(["乙的內容"]);
    router.history.back();
    await expect.element(row("甲")).toBeVisible();
    await userEvent.click(row("甲"));
    await expect.poll(() => isAt(then)).toBe(true);
    await forAWhile();
    expect(isAt(then)).toBe(true);
    await typeAtCaret("X");
    expect(linesIn(0)[4]).toBe("第 5 行X");
    await undo();
    expect(linesIn(0)[4]).toBe("第 5 行");
  });

  test("on a phone, going back and in again any number of times leaves it exactly where it was", async () => {
    await showOnPhone();
    // The browser's own history: it scrolls the page itself as it goes back, which one in memory never does.
    const address = location.href;
    window.history.pushState(null, "", "/");
    const history = createBrowserHistory();
    onTestFinished(() => {
      unmountApps();
      history.destroy();
      window.history.replaceState(null, "", address);
    });
    // A long list: come back above the note before that has gone, it moves the page.
    const others = Array.from({ length: 60 }, (_, index) => [`別的 ${index}.md`, "文"] as const);
    const vault = createMemoryVault({
      name: "很多筆記",
      files: { ...Object.fromEntries(others), "甲.md": LONG.join("\n") },
    });
    await renderApp("/", fakeVaultSource({ start: { _tag: "Ready", vault } }), { history });
    const row = page.getByRole("link", { name: /^甲 /u });
    await userEvent.click(row);
    await expect.poll(() => linesIn(0).length).toBe(LONG.length);
    // With a line half under the top bar.
    await leaveAt(4, 2520);
    const then = topLine();
    const scrolled = pageScroller().scrollTop;
    for (let visit = 0; visit < 3; visit += 1) {
      window.history.back();
      await expect.element(row).toBeVisible();
      await forAWhile();
      // Kept as it was seen, not as the page moved while it was leaving.
      expect(Object.values(localStorage).join("\n")).toContain(`"scrolled":${scrolled},`);
      await userEvent.click(row);
      await expect.poll(() => isAt(then)).toBe(true);
      await forAWhile();
      expect(topLine().says).toBe(then.says);
      expect(topLine().below).toBeCloseTo(then.below, 0);
    }
  });

  test("what was typed there can be undone, and then done again", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("一");
    await userEvent.keyboard("{Enter}二");
    await openRow("乙");
    await expect.poll(() => vault.textOf("甲.md")?.startsWith("第 1 行一\n二\n")).toBe(true);
    await openRow("甲");
    editorAt(0).focus();
    await undo();
    expect(linesIn(0).slice(0, 2)).toEqual(["第 1 行一", ""]);
    await undo();
    await undo();
    expect(linesIn(0).slice(0, 2)).toEqual(["第 1 行", "第 2 行"]);
    await openRow("乙");
    await openRow("甲");
    editorAt(0).focus();
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}");
    expect(linesIn(0)[0]).toBe("第 1 行一");
  });

  test("whose file was changed elsewhere meanwhile, there is nothing to undo, and nothing of that is lost", async () => {
    const vault = vaultOf({ ...FILES, "甲.md": "一\n二" });
    const { clock } = await openAppOn(vault, "/n/甲.md");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("這裡");
    await openRow("乙");
    await expect.poll(() => vault.textOf("甲.md")).toBe("一這裡\n二");
    vault.writeOutside("甲.md", "一這裡\n二\n別處");
    await openRow("甲");
    await expect.poll(() => linesIn(0)).toEqual(["一這裡", "二", "別處"]);
    editorAt(0).focus();
    await undo();
    clock.advance(2000);
    await forAWhile();
    expect(linesIn(0)).toEqual(["一這裡", "二", "別處"]);
    expect(vault.textOf("甲.md")).toBe("一這裡\n二\n別處");
  });
});

describe("Kushi opened again", () => {
  const again = async (vault: MemoryVault, path = "/n/甲.md") => {
    window.dispatchEvent(new Event("pagehide"));
    unmountApps();
    await openAppOn(vault, path);
    await expect.poll(() => linesIn(0).length).toBeGreaterThan(0);
  };

  test("a note is where it was, though nothing else was opened before", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await leaveAt(4, 1800);
    const then = topLine();
    await again(vault);
    await expect.poll(() => isAt(then)).toBe(true);
    await typeAtCaret("X");
    expect(linesIn(0)[4]).toBe("第 5 行X");
  });

  test("in a text changed elsewhere, it is at the nearest place", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await leaveAt(100, 2600);
    const then = topLine();
    vault.writeOutside("甲.md", ["新的一行", "再一行", ...LONG].join("\n"));
    await again(vault);
    await expect.poll(() => isAt(then)).toBe(true);
    await typeAtCaret("X");
    expect(linesIn(0)[102]).toBe("第 101 行X");
  });

  test("in a text shorter now, it is at its end", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await leaveAt(100, 2600);
    vault.writeOutside("甲.md", "短\n的");
    await again(vault);
    await typeAtCaret("X");
    expect(linesIn(0)).toEqual(["短", "的X"]);
  });

  test("with no room for its pane at first, a note is where it was once that shows, whatever was done before", async () => {
    const vault = vaultOf();
    const app = await openAppOn(vault, "/n/甲.md");
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await leaveAt(4, 1800);
    const then = topLine();
    await userEvent.click(editorIn("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    /** What is kept of 甲, whichever note was left last. */
    const kept = () =>
      parseNotePlaces(JSON.parse(localStorage.getItem("kushi-note-places:筆記庫") ?? "[]")).find(
        ([path]) => path === "甲.md",
      )?.[1];
    const loadAgain = async () => {
      window.dispatchEvent(new Event("pagehide"));
      unmountApps();
      expect(kept()).toMatchObject({ scrolled: 1800, caret: { line: 4 } });
      const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
      await renderApp("/", source, { history: app.router.history });
      await expect.poll(shown).toEqual(["「乙」"]);
      // 甲's is on the page all the same, behind.
      await expect.poll(() => document.querySelectorAll(".kushi-line").length).toBe(151);
      await userEvent.click(editorIn("乙"));
      await userEvent.keyboard("{ArrowDown}");
    };
    await page.viewport(720, 800);
    await loadAgain();
    // Left before it was ever seen, it is where it was still.
    await loadAgain();
    await userEvent.click(page.getByRole("button", { name: "另外 1 格" }));
    await userEvent.click(page.getByRole("menuitem", { name: "甲" }));
    await expect.poll(shown).toEqual(["「甲」"]);
    await expect.poll(() => isAt(then)).toBe(true);
    await forAWhile();
    expect(isAt(then)).toBe(true);
    await typeAtCaret("X");
    expect(linesIn(0)[4]).toBe("第 5 行X");
  });

  test("with storage full since, a note is where it was left last, not where it was kept", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await leaveAt(4, 900);
    await openRow("乙");
    const stored = localStorage.getItem("kushi-note-places:筆記庫");
    expect(stored).toContain('"scrolled":900,');
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      // oxlint-disable-next-line kushi/no-throw -- simulates a full quota
      throw new DOMException("full", "QuotaExceededError");
    });
    onTestFinished(() => full.mockRestore());
    await openRow("甲");
    await leaveAt(4, 1800);
    const then = topLine();
    await openRow("乙");
    await openRow("甲");
    await expect.poll(() => isAt(then)).toBe(true);
    expect(localStorage.getItem("kushi-note-places:筆記庫")).toBe(stored);
    // Room again: what is kept next is the latest.
    full.mockRestore();
    await openRow("乙");
    expect(localStorage.getItem("kushi-note-places:筆記庫")).toContain('"scrolled":1800,');
  });

  test("with storage refused, notes open as they always did", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      // oxlint-disable-next-line kushi/no-throw -- simulates blocked site data
      throw new DOMException("blocked", "SecurityError");
    });
    try {
      const vault = vaultOf();
      await openAppOn(vault, "/n/甲.md");
      await leaveAt(4, 1800);
      const then = topLine();
      await openRow("乙");
      await openRow("甲");
      await expect.poll(() => isAt(then)).toBe(true);
      await again(vault);
      expect(topLine().says).toBe("第 1 行");
    } finally {
      setItem.mockRestore();
    }
  });
});

describe("a note renamed or deleted since", () => {
  test("renamed, its place and what can be undone go along", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await clickAtEnd(0, 4);
    await userEvent.keyboard("一");
    await scrollTo(pageScroller(), 1800);
    const then = topLine();
    await openRow("乙");
    await renameRow("甲", "甲二.md");
    await openRow("甲二");
    await expect.poll(() => isAt(then)).toBe(true);
    editorAt(0).focus();
    await undo();
    expect(linesIn(0)[4]).toBe("第 5 行");
  });

  test("deleted, another one of its name begins at its start, with nothing to undo", async () => {
    const vault = vaultOf();
    await openAppOn(vault, "/n/甲.md");
    await clickAtEnd(0, 4);
    await userEvent.keyboard("一");
    await scrollTo(pageScroller(), 1800);
    const text = linesIn(0).join("\n");
    await openRow("乙");
    await deleteEntry("甲");
    await expect.poll(() => treeRow("甲").query()).toBeNull();
    vault.writeOutside("甲.md", text);
    comeBack();
    await expect.element(treeRow("甲")).toBeVisible();
    await openRow("甲");
    expect(topLine().says).toBe("第 1 行");
    editorAt(0).focus();
    await undo();
    expect(linesIn(0)[4]).toBe("第 5 行一");
  });
});

describe("a note in two panes", () => {
  test("is where the pane in use had it", async () => {
    await openAppOn(vaultOf(), "/n/甲.md");
    await splitRight();
    const [left, right] = panes();
    if (left === undefined || right === undefined) return panic("no two panes");
    await scrollTo(left, 900);
    await scrollTo(right, 1800);
    await clickAtEnd(1, 75);
    await frame();
    const then = topLine(1);
    window.dispatchEvent(new Event("pagehide"));
    unmountApps();
    await openAppOn(vaultOf(), "/n/甲.md");
    await expect.poll(() => linesIn(0).length).toBe(LONG.length);
    await expect.poll(() => isAt(then)).toBe(true);
    await typeAtCaret("X");
    return expect(linesIn(0)[75]).toBe("第 76 行X");
  });

  test("the one left while the other goes on does not say where it is", async () => {
    await openAppOn(vaultOf(), "/n/甲.md");
    await splitRight();
    const [left, right] = panes();
    if (left === undefined || right === undefined) return panic("no two panes");
    await scrollTo(left, 900);
    await scrollTo(right, 1800);
    await clickAtEnd(1, 75);
    await frame();
    const then = topLine(1);
    await userEvent.click(page.getByRole("button", { name: "關閉這一格" }).first());
    await expect.poll(shown).toEqual(["「甲」"]);
    await openRow("乙");
    await openRow("甲");
    return expect.poll(() => isAt(then)).toBe(true);
  });

  test("opened in one more, it begins where it is now", async () => {
    await openAppOn(vaultOf(), "/n/甲.md");
    await leaveAt(4, 1800);
    const then = topLine();
    await clickBeside(treeRow("甲"));
    await expect.poll(() => panes().length).toBe(2);
    await expect.poll(() => linesIn(1).length).toBe(LONG.length);
    await expect.poll(() => lineIn(1, 0).isConnected && isAt(then, 1)).toBe(true);
  });
});
