// 在目錄樹中顯示: the command that shows the open file's row in the file tree,
// and the tree that scrolls to the row of each file opened. In a browser, for
// what is in sight in the sidebar and where the focus and the caret are.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { BOARD_PATH, pane, vaultWith } from "./canvas-testing.ts";
import {
  clickAtEnd,
  editorAt,
  editorIn,
  forAWhile,
  linesIn,
  openSideBySide,
  shown,
  treeRow,
} from "./panes-testing.ts";
import {
  openCommandPalette,
  openVaultOf,
  paletteRows,
  renderApp,
  runInPalette,
  showFileTreeIn,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const COMMAND = "在目錄樹中顯示";

/** More notes than the sidebar has room for, in the order the tree has them. */
const MANY = Array.from({ length: 90 }, (_, index) => `筆記${index + 100}`);
const FILES = [...MANY.map((name) => `專案/${name}.md`), "散步.md", "圖.canvas"];

const press = () => userEvent.keyboard("{ControlOrMeta>}{Shift>}j{/Shift}{/ControlOrMeta}");

/** Presses, and tells whether the key was kept from the browser. */
const kept = async () => {
  const pressed: boolean[] = [];
  const listen = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() === "j") pressed.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", listen);
  await press();
  window.removeEventListener("keydown", listen);
  return pressed;
};

const scroller = (): Element =>
  document.querySelector(".sidebar-body") ?? panic("no file tree in the sidebar");

/** Where the row `name` is in what the tree scrolls in: 0 at its top, 1 at its bottom; undefined when not whole in sight. */
const placeOf = (name: string): number | undefined => {
  const row = treeRow(name).query()?.getBoundingClientRect();
  const { top, bottom, height } = scroller().getBoundingClientRect();
  if (row === undefined || row.height === 0) return undefined;
  if (row.top < top - 0.5 || row.bottom > bottom + 0.5) return undefined;
  return (row.top - top) / height;
};

const inSight = (name: string) => expect.poll(() => placeOf(name)).toBeDefined();
const tree = () => page.getByRole("tree", { name: "目錄樹" });
const ready = () => expect.poll(() => linesIn(0)).toEqual(["原本的", ""]);

/** Opens the note called `name` from the quick switcher. */
const openByName = async (name: string) => {
  await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await userEvent.keyboard(name);
  await expect.poll(() => paletteRows()[0]).toBe(name);
  await userEvent.keyboard("{Enter}");
};

describe("the command", () => {
  test("shows the note's row in place of the note list, its folders open, the focus on it", async () => {
    await openVaultOf(FILES, "/n/專案/筆記170.md");
    await ready();
    await userEvent.click(editorAt(0));
    expect(await kept()).toEqual([true]);
    await expect.element(treeRow("筆記170")).toHaveFocus();
    // With its ring, though the last thing done in the note was a click.
    expect(treeRow("筆記170").element().matches(":focus-visible")).toBe(true);
    await inSight("筆記170");
    // Around the middle, for the files next to it to be seen too.
    expect(placeOf("筆記170")).toBeGreaterThan(0.25);
    expect(placeOf("筆記170")).toBeLessThan(0.75);
    unmountApps();

    // The sidebar stays on the tree.
    await openVaultOf(FILES);
    await expect.element(tree()).toBeVisible();
  });

  test("from the command palette, opens the sidebar and a folder closed by hand", async () => {
    showFileTreeIn("筆記庫");
    await openVaultOf(FILES, "/n/專案/筆記170.md");
    await ready();
    await inSight("筆記170");
    await userEvent.click(treeRow("專案"));
    await expect.element(treeRow("筆記170")).not.toBeInTheDocument();
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}\\{/Shift}{/ControlOrMeta}");
    await expect.element(tree()).not.toBeInTheDocument();

    await runInPalette(COMMAND);
    await expect.element(treeRow("筆記170")).toHaveFocus();
    await inSight("筆記170");
  });

  test("Enter on the row goes back to the note, the caret where it was", async () => {
    await openVaultOf(FILES, "/n/專案/筆記170.md");
    await ready();
    await clickAtEnd(0, 0);
    await userEvent.keyboard("{ArrowLeft}");
    await press();
    await expect.element(treeRow("筆記170")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement).toBe(editorAt(0));
    await userEvent.keyboard("寫");
    await expect.poll(() => linesIn(0)).toEqual(["原本寫的", ""]);
  });

  test("finds a canvas too, and Enter goes back to it", async () => {
    const vault = vaultWith({ nodes: [], edges: [] }, { "散步.md": "" });
    await renderApp(`/n/${BOARD_PATH}`, fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await expect.element(pane()).toBeVisible();
    await press();
    await expect.element(treeRow("板.canvas")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(pane()).toHaveFocus();
  });

  test("goes back to the pane of a canvas that cannot be read", async () => {
    await openVaultOf(FILES, "/n/圖.canvas");
    await expect.element(page.getByRole("main")).toBeVisible();
    await press();
    await expect.element(treeRow("圖.canvas")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement).toBe(document.querySelector(".pane"));
  });

  test("is about the pane in use", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    await expect.poll(() => linesIn(1)).toEqual(["原本的", ""]);
    await userEvent.click(editorIn("甲"));
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await press();
    await expect.element(treeRow("甲")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement).toBe(editorIn("甲"));
    expect(shown()).toEqual(["「甲」", "乙"]);
  });

  test("over a dialog does nothing, and is kept from the browser", async () => {
    await openVaultOf(FILES, "/n/散步.md");
    await ready();
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    await expect.element(page.getByRole("dialog")).toBeVisible();
    expect(await kept()).toEqual([true]);
    await expect.element(tree()).not.toBeInTheDocument();
  });

  test("is not there with no file open, nor on a phone: the keys are the browser's", async () => {
    await openVaultOf(FILES, "/tasks");
    await expect.element(page.getByRole("main")).toBeVisible();
    expect(await kept()).toEqual([false]);
    await openCommandPalette();
    await expect.poll(paletteRows).toContain("設定");
    expect(paletteRows()).not.toContain(COMMAND);
    unmountApps();

    await showOnPhone();
    await openVaultOf(FILES, "/n/散步.md");
    await ready();
    expect(await kept()).toEqual([false]);
    await openCommandPalette();
    await expect.poll(paletteRows).toContain("設定");
    expect(paletteRows()).not.toContain(COMMAND);
  });

  test("Enter held down on the row writes nothing in the note", async () => {
    await openVaultOf(FILES, "/n/專案/筆記170.md");
    await ready();
    await clickAtEnd(0, 0);
    await press();
    await expect.element(treeRow("筆記170")).toHaveFocus();
    await userEvent.keyboard("{Enter>5/}");
    await expect.poll(() => document.activeElement).toBe(editorAt(0));
    await forAWhile();
    expect(linesIn(0)).toEqual(["原本的", ""]);
  });

  test("from another row's open menu, closes it and goes to the note's row", async () => {
    showFileTreeIn("筆記庫");
    await openVaultOf(FILES, "/n/專案/筆記170.md");
    await ready();
    await inSight("筆記170");
    scroller().scrollTop = 0;
    await userEvent.click(treeRow("筆記105"), { button: "right" });
    await expect.element(page.getByRole("menuitem", { name: /^改名/ })).toBeVisible();
    await press();
    await expect.element(page.getByRole("menuitem", { name: /^改名/ })).not.toBeInTheDocument();
    await forAWhile();
    await expect.element(treeRow("筆記170")).toHaveFocus();
    await inSight("筆記170");

    // The next menu gives the focus back to its row.
    await userEvent.click(treeRow("筆記170"), { button: "right" });
    await userEvent.keyboard("{Escape}");
    await expect.element(treeRow("筆記170")).toHaveFocus();
  });
});

describe("the tree scrolls to the file opened", () => {
  const openInTree = async (path: string) => {
    showFileTreeIn("筆記庫");
    const opened = await openVaultOf(FILES, path);
    await ready();
    return opened;
  };

  test("as the vault opens, and as another is opened, the focus staying in the note", async () => {
    await openInTree("/n/專案/筆記170.md");
    await inSight("筆記170");
    expect(document.activeElement).toBe(document.body);
    await clickAtEnd(0, 0);
    await openByName("筆記110");
    await inSight("筆記110");
    expect(tree().element().contains(document.activeElement)).toBe(false);
  });

  test("but not where its row is in sight already", async () => {
    await openInTree("/n/專案/筆記130.md");
    await inSight("筆記130");
    const before = scroller().scrollTop;
    await userEvent.click(treeRow("筆記133"));
    await expect.element(treeRow("筆記133")).toHaveAttribute("aria-current", "page");
    await forAWhile();
    expect(scroller().scrollTop).toBe(before);
  });

  test("once: scrolled away or closed by hand, it stays so as the vault is listed again", async () => {
    const { vault } = await openInTree("/n/專案/筆記170.md");
    await inSight("筆記170");
    scroller().scrollTop = 0;
    vault.writeOutside("專案/筆記0.md", "新的\n");
    window.dispatchEvent(new Event("focus"));
    await expect.element(treeRow("筆記0")).toBeInTheDocument();
    await forAWhile();
    expect(scroller().scrollTop).toBe(0);

    await userEvent.click(treeRow("專案"));
    await expect.element(treeRow("筆記170")).not.toBeInTheDocument();
    await userEvent.click(treeRow("專案"));
    await expect.element(treeRow("筆記170")).toBeInTheDocument();
    await forAWhile();
    expect(scroller().scrollTop).toBe(0);
  });

  test("nor as the note is renamed", async () => {
    await openInTree("/n/專案/筆記170.md");
    await inSight("筆記170");
    scroller().scrollTop = 0;
    await userEvent.click(page.getByRole("textbox", { name: "筆記名稱" }));
    await userEvent.keyboard("{End}新{Enter}");
    await expect.element(treeRow("筆記170新")).toHaveAttribute("aria-current", "page");
    await expect
      .element(treeRow("筆記170新"))
      .toHaveAttribute("data-entry-path", "專案/筆記170新.md");
    await forAWhile();
    expect(scroller().scrollTop).toBe(0);
  });

  test("as another pane is gone to", async () => {
    await openSideBySide(["專案/筆記110.md", "散步.md"], FILES);
    await expect.poll(() => linesIn(1)).toEqual(["原本的", ""]);
    await inSight("散步");
    await userEvent.click(editorIn("筆記110"));
    await inSight("筆記110");
    expect(document.activeElement).toBe(editorIn("筆記110"));
  });

  test("as the sidebar opens again, for a note opened meanwhile", async () => {
    await openInTree("/n/專案/筆記110.md");
    const toggle = () => userEvent.keyboard("{ControlOrMeta>}{Shift>}\\{/Shift}{/ControlOrMeta}");
    await toggle();
    await openByName("筆記170");
    await toggle();
    await inSight("筆記170");
    expect(tree().element().contains(document.activeElement)).toBe(false);
  });
});
