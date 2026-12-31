// The menu of a note in the note list (筆記清單), and its keys: the same as a
// file's in the file tree. What renaming, moving and deleting do in every
// case is for the file tree's tests.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { platform } from "../editor/view/index.ts";
import { deleteItem, dialog, dialogButton, pressDelete } from "./delete-testing.ts";
import { openAppOn, storedFile, storedTask, tasksFileText } from "./tasks/testing.ts";
import {
  addressOf,
  comeBack,
  showOnPhone,
  subfolderChip,
  textsOf,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const at = (hour: number) => new Date(2026, 11, 23, hour);
/** A vault of three notes, listed 甲, 乙, 丙. */
const three = () => {
  const vault = createMemoryVault({ name: "筆記庫", files: { "收集/其他.txt": "" } });
  vault.writeOutside("甲.md", "甲的內容\n", at(8));
  vault.writeOutside("收集/乙.md", "見 [[甲]]\n", at(7));
  vault.writeOutside("丙.md", "丙的內容\n", at(6));
  return vault;
};
const open = async (vault: MemoryVault, address = "/") => {
  const app = await openAppOn(vault, address);
  await expect.poll(names).toContain("甲");
  return app;
};

const list = () => page.getByRole("navigation", { name: "筆記清單" });
const row = (name: string) => list().getByRole("link", { name: new RegExp(`^${name} `) });
const names = () => textsOf(".note-list-name");
const openMenu = (name: string) => userEvent.click(row(name), { button: "right" });
const items = () => textsOf("[popover]:popover-open [role=menuitem]");
const item = (name: RegExp) => page.getByRole("menuitem", { name });
const box = () => list().getByRole("textbox");
const focused = () =>
  document.activeElement instanceof HTMLElement
    ? document.activeElement.dataset["notePath"]
    : undefined;
const notices = () => textsOf(".notice").join("");

describe("the menu of a note in the note list", () => {
  test("has what a file's has in the file tree; Esc closes it, back on the row", async () => {
    await open(three());
    await openMenu("乙");
    await expect.element(item(/^改名/)).toHaveFocus();
    expect(items()).toEqual([
      "改名F2",
      "搬移到…",
      platform() === "apple" ? "刪除⌘⌫" : "刪除Delete",
    ]);
    await expect.element(deleteItem()).toHaveAttribute("data-tone", "danger");
    await userEvent.keyboard("{Escape}");
    await expect.poll(focused).toBe("收集/乙.md");
  });

  test("刪除 asks first, then the note goes, the one open left as it is, the focus on the next row", async () => {
    const vault = three();
    const { router } = await open(vault, "/n/丙.md");
    await openMenu("甲");
    await userEvent.click(deleteItem());
    await expect.element(page.getByRole("dialog", { name: "刪除「甲」？" })).toBeVisible();
    expect(vault.textOf("甲.md")).toBe("甲的內容\n");
    await userEvent.click(dialogButton("刪除"));
    await expect.poll(names).not.toContain("甲");
    expect(vault.textOf(".trash/甲.md")).toBe("甲的內容\n");
    await expect.poll(notices).toBe("已把「甲」移到 .trash。");
    await expect.poll(focused).toBe("收集/乙.md");
    expect(addressOf(router)).toBe("/n/丙.md");
  });

  test("搬移到… moves it, the focus on its row", async () => {
    const vault = three();
    await open(vault);
    await openMenu("丙");
    await userEvent.click(item(/^搬移到/));
    await expect.element(page.getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("收集{Enter}");
    await expect.poll(() => vault.textOf("收集/丙.md")).toBe("丙的內容\n");
    await expect.poll(focused).toBe("收集/丙.md");
  });

  test("moved out of the filter folder, the focus goes to the row beside it", async () => {
    const vault = three();
    vault.writeOutside("收集/丁.md", "丁的內容\n", at(5));
    await open(vault);
    await userEvent.click(subfolderChip("收集"));
    await expect.poll(names).toEqual(["乙", "丁"]);
    await openMenu("乙");
    await userEvent.click(item(/^搬移到/));
    await userEvent.keyboard("{Enter}");
    await expect.poll(names).toEqual(["丁"]);
    await expect.poll(focused).toBe("收集/丁.md");
  });

  test("the browser's own comes on a phone", async () => {
    await showOnPhone();
    await open(three());
    const kept: boolean[] = [];
    window.addEventListener("contextmenu", (event) => kept.push(!event.defaultPrevented), {
      once: true,
    });
    await openMenu("甲");
    expect(kept).toEqual([true]);
    expect(items()).toEqual([]);
  });
});

describe("renaming in the note list", () => {
  test("改名 is done in the row, links rewritten, and nothing is opened", async () => {
    const vault = three();
    const { router } = await open(vault, "/n/丙.md");
    await openMenu("甲");
    await userEvent.click(item(/^改名/));
    await expect.element(box()).toHaveFocus();
    await expect.element(box()).toHaveValue("甲.md");
    await userEvent.keyboard("新的{Enter}");
    await expect.poll(() => vault.textOf("新的.md")).toBe("甲的內容\n");
    // 乙 comes first: its link was rewritten just now.
    await expect.poll(names).toEqual(["乙", "新的", "丙"]);
    expect(vault.textOf("收集/乙.md")).toBe("見 [[新的]]\n");
    await expect.poll(focused).toBe("新的.md");
    expect(addressOf(router)).toBe("/n/丙.md");
  });

  test("a name taken in its folder is said under it; Esc leaves the name", async () => {
    const vault = three();
    await open(vault);
    await openMenu("甲");
    await userEvent.click(item(/^改名/));
    await userEvent.keyboard("丙");
    await expect.element(list().getByText("這個目錄裡已經有「丙.md」。")).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await expect.element(box()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(focused).toBe("甲.md");
    expect(names()).toEqual(["甲", "乙", "丙"]);
  });

  test("changed elsewhere meanwhile, the row stays where it is, with what was typed", async () => {
    const vault = three();
    vault.writeOutside("丙.md", "丙的內容\n", new Date(2026, 11, 22));
    await open(vault);
    await openMenu("丙");
    await userEvent.click(item(/^改名/));
    await userEvent.keyboard("打到一半");
    vault.writeOutside("丁.md", "新的一篇\n", at(9));
    vault.writeOutside("丙.md", "改過\n", new Date(2026, 11, 23, 8, 59));
    comeBack();
    // Listed again, with the new note.
    await expect.element(page.getByText("4 篇")).toBeVisible();
    await expect.element(box()).toHaveValue("打到一半.md");
    await userEvent.keyboard("{Enter}");
    await expect.poll(names).toEqual(["丁", "打到一半", "甲", "乙"]);
    await expect.poll(focused).toBe("打到一半.md");
  });

  test("a row that moves past those drawn so far still gets the focus back", async () => {
    const vault = createMemoryVault({ name: "筆記庫", files: {} });
    vault.writeOutside("主題.md", "主題的內容\n", at(8));
    // Rewriting their links makes them all newer.
    for (let n = 1; n <= 90; n += 1) {
      vault.writeOutside(`第 ${n} 篇.md`, "[[主題]]\n", new Date(2026, 11, 1, 12, n));
    }
    await openAppOn(vault, "/");
    await expect.poll(() => names()[0]).toBe("主題");
    row("主題").element().focus();
    await userEvent.keyboard("{F2}");
    await userEvent.keyboard("新主題{Enter}");
    await expect.poll(focused).toBe("新主題.md");
    expect(names().at(-1)).toBe("新主題");
  });

  test("the row keeps its height, and its other lines", async () => {
    await open(three());
    const heightOf = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().height;
    const before = heightOf('[data-note-path="甲.md"]');
    const next = row("乙").element().getBoundingClientRect().top;
    await openMenu("甲");
    await userEvent.click(item(/^改名/));
    await expect.element(box()).toBeVisible();
    expect(heightOf(".note-list-renamed")).toBe(before);
    expect(row("乙").element().getBoundingClientRect().top).toBe(next);
    await expect.element(list().getByText("甲的內容")).toBeVisible();
  });

  const README = "專案/陽台/README.md";
  const withMainNote = () => {
    const vault = three();
    vault.writeOutside(README, "為什麼\n", at(9));
    vault.writeOutside(
      taskStorePath,
      tasksFileText([storedTask("把陽台變成菜園", { folder: "專案/陽台" })]),
    );
    return vault;
  };

  test("a main note is called as its task: that is what is renamed, never the file", async () => {
    const vault = withMainNote();
    const { clock } = await open(vault);
    await expect.poll(names).toContain("把陽台變成菜園");
    await openMenu("把陽台變成菜園");
    await userEvent.click(item(/^改名/));
    await expect.element(box()).toHaveValue("把陽台變成菜園");
    await userEvent.keyboard("種番茄/辣椒{Enter}");
    await expect.poll(names).toContain("種番茄/辣椒");
    await expect.poll(focused).toBe(README);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(taskStorePath)).toContain("種番茄/辣椒");
    expect(vault.textOf(README)).toBe("為什麼\n");
  });

  test("a main note deleted, its task and the folder it is linked to stay", async () => {
    const vault = withMainNote();
    vault.writeOutside("專案/陽台/預算.md", "表格\n", at(5));
    await open(vault);
    await expect.poll(names).toContain("把陽台變成菜園");
    await openMenu("把陽台變成菜園");
    await userEvent.click(deleteItem());
    await userEvent.click(dialogButton("刪除"));
    await expect.poll(names).toEqual(["甲", "乙", "丙", "預算"]);
    expect(vault.textOf(README)).toBeUndefined();
    expect(vault.textOf("專案/陽台/預算.md")).toBe("表格\n");
    expect(storedFile(vault).tasks).toMatchObject([
      { title: "把陽台變成菜園", folder: "專案/陽台" },
    ]);
  });

  test("a main note's title emptied, or left with Esc, stays", async () => {
    await open(withMainNote());
    for (const keys of ["{Delete}{Enter}", "別的{Escape}"]) {
      await expect.poll(names).toContain("把陽台變成菜園");
      await openMenu("把陽台變成菜園");
      await userEvent.click(item(/^改名/));
      await expect.element(box()).toHaveFocus();
      await userEvent.keyboard(keys);
      await expect.poll(focused).toBe(README);
      expect(names()).toContain("把陽台變成菜園");
    }
  });
});

describe("while a move is under way, in the note list", () => {
  /** An app on `three` whose moves wait for `release`. */
  const openSlow = async (address?: string) => {
    const vault = three();
    const gate = Promise.withResolvers<void>();
    const slow: MemoryVault = {
      ...vault,
      moveFile: async (from, to, expected) => {
        await gate.promise;
        return vault.moveFile(from, to, expected);
      },
    };
    await open(slow, address);
    return { vault, release: gate.resolve };
  };

  test("a note renamed has its new name and the mark, and no second rename", async () => {
    const { vault, release } = await openSlow();
    await openMenu("甲");
    await userEvent.click(item(/^改名/));
    await userEvent.keyboard("丁{Enter}");
    await expect.poll(names).toContain("丁");
    await expect.element(list().getByRole("img", { name: "正在改名…" })).toBeVisible();
    expect(vault.textOf("丁.md")).toBeUndefined();
    await openMenu("丁");
    await expect.element(item(/^改名/)).toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByText("還在改名或搬移", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    release();
    await expect.poll(() => vault.textOf("丁.md")).toBe("甲的內容\n");
    await expect.element(list().getByRole("img", { name: "正在改名…" })).not.toBeInTheDocument();
    expect(names()).toContain("丁");
  });

  test("a note moved to another folder is marked where it is", async () => {
    const { vault, release } = await openSlow();
    await openMenu("甲");
    await userEvent.click(item(/^搬移到…/));
    await userEvent.keyboard("收集{Enter}");
    await expect.element(list().getByRole("img", { name: "正在搬移…" })).toBeVisible();
    expect(names()).toContain("甲");
    release();
    await expect.poll(() => vault.textOf("收集/甲.md")).toBe("甲的內容\n");
    await expect.element(list().getByRole("img", { name: "正在搬移…" })).not.toBeInTheDocument();
  });
});

describe("the keys on a row of the note list", () => {
  test("F2 renames it, Delete (⌘⌫ on Apple platforms) asks to delete it", async () => {
    const vault = three();
    await open(vault);
    row("乙").element().focus();
    await userEvent.keyboard("{F2}");
    await expect.element(box()).toHaveValue("乙.md");
    await userEvent.keyboard("{Escape}");
    await expect.poll(focused).toBe("收集/乙.md");
    await pressDelete();
    await expect.element(page.getByRole("dialog", { name: "刪除「乙」？" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dialog().query()).toBeNull();
    await expect.poll(focused).toBe("收集/乙.md");
    expect(vault.textOf("收集/乙.md")).toBe("見 [[甲]]\n");
  });

  test("the last row deleted, the focus goes to the one before", async () => {
    await open(three());
    row("丙").element().focus();
    await pressDelete();
    await userEvent.click(dialogButton("刪除"));
    await expect.poll(names).toEqual(["甲", "乙"]);
    await expect.poll(focused).toBe("收集/乙.md");
  });
});
