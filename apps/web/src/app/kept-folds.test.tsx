// What is folded (收合) in a note is as it was the next time that is open,
// and the commands that fold all of it. Folding itself is for
// section-folds.test.tsx and editor.section-folds.test.ts.
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { deleteEntry } from "./delete-testing.ts";
import {
  clickAtEnd,
  editorAt,
  linesIn,
  panes,
  renameRow,
  shown,
  splitRight,
  treeRow,
} from "./panes-testing.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import {
  comeBack,
  openCommandPalette,
  paletteRows,
  runInPalette,
  showFileTreeIn,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";

beforeEach(() => showFileTreeIn("筆記庫"));
afterEach(unmountApps);

const TRIP = "# 旅行\n開頭\n## 交通\n買票\n### 租車\n比價\n## 行李\n- 衣服\n  - 外套\n- 相機";
const FILES = { "甲.md": TRIP, "乙.md": "乙的內容" };

const notes = (files: Readonly<Record<string, string>> = FILES) =>
  createMemoryVault({ name: "筆記庫", files });

const paneAt = (index: number) => panes()[index] ?? panic("no such pane");
const line = (text: string, index = 0) =>
  Array.from(paneAt(index).querySelectorAll(".kushi-line")).find((each) =>
    each.textContent?.includes(text),
  ) ?? panic(`no line ${text}`);
const toggle = (text: string, index = 0) =>
  line(text, index).querySelector<HTMLElement>(":scope > button") ?? panic(`${text} does not fold`);
const press = (text: string, index = 0) => userEvent.click(toggle(text, index));
/** The headings and items folded in a pane, by what they say. */
const folded = (index = 0) =>
  Array.from(paneAt(index).querySelectorAll('.kushi-line > button[aria-expanded="false"]')).map(
    (button) => button.ariaLabel,
  );

const isSeen = (text: string) =>
  line(text).checkVisibility() && line(text).closest("[hidden]") === null;

const openRow = async (name: string) => {
  await userEvent.click(treeRow(name));
  await expect.poll(() => shown().includes(`「${name}」`)).toBe(true);
  await expect.poll(() => linesIn(0).length).toBeGreaterThan(0);
};
/** Kushi loaded again: nothing of it is left but what the device keeps. */
const again = async (vault: MemoryVault, path = "/n/甲.md") => {
  window.dispatchEvent(new Event("pagehide"));
  unmountApps();
  await openAppOn(vault, path);
  await expect.poll(() => document.querySelectorAll(".kushi-line").length).toBeGreaterThan(0);
};

describe("back at a note", () => {
  test("a note embedded that was folded is, also after a reload and in a note renamed", async () => {
    const vault = notes({ "甲.md": "前\n![[乙]]\n後", "乙.md": "乙的內容", "丙.md": "別的" });
    const chevron = () => document.querySelector<HTMLElement>(".kushi-note-embed-fold");
    const isFolded = () => chevron()?.ariaExpanded === "false";
    await openAppOn(vault, "/n/甲.md");
    await expect.poll(chevron).not.toBeNull();
    await userEvent.click(chevron() ?? panic("no chevron"));
    expect(isFolded()).toBe(true);
    await openRow("丙");
    await openRow("甲");
    await expect.poll(isFolded).toBe(true);
    await renameRow("甲", "丁.md");
    await expect.poll(() => vault.textOf("丁.md")).toBeDefined();
    await again(vault, "/n/丁.md");
    await expect.poll(isFolded).toBe(true);
  });

  test("what was folded is, and nothing else, also once Kushi is loaded again", async () => {
    const vault = notes();
    await openAppOn(vault, "/n/甲.md");
    await press("租車");
    await press("交通");
    await press("衣服");
    await openRow("乙");
    await openRow("甲");
    expect(folded()).toEqual(["交通", "租車", "衣服"]);
    await press("交通");
    await again(vault);
    expect(folded()).toEqual(["租車", "衣服"]);
    expect(vault.textOf("甲.md")).toBe(TRIP);
  });

  test("changed elsewhere meanwhile, what says the same still is, and the rest is open", async () => {
    const vault = notes({ ...FILES, "甲.md": "# 待辦\n一\n# 行李\n二\n# 待辦\n三" });
    await openAppOn(vault, "/n/甲.md");
    await press("行李");
    await userEvent.click(line("三").previousElementSibling?.querySelector("button") ?? panic(""));
    await openRow("乙");
    vault.writeOutside("甲.md", "# 待辦\n一\n新的\n# 裝備\n二\n# 待辦\n三");
    await openRow("甲");
    await expect.poll(() => linesIn(0)).toContain("新的");
    expect(folded()).toEqual(["待辦"]);
    expect(isSeen("一")).toBe(true);
    expect(isSeen("三")).toBe(false);
  });

  test("renamed meanwhile, it is folded as it was; deleted, one of its name is not", async () => {
    const vault = notes();
    await openAppOn(vault, "/n/甲.md");
    await press("交通");
    await openRow("乙");
    await renameRow("甲", "甲二.md");
    await openRow("甲二");
    expect(folded()).toEqual(["交通"]);
    await openRow("乙");
    await deleteEntry("甲二");
    await expect.poll(() => treeRow("甲二").query()).toBeNull();
    vault.writeOutside("甲二.md", TRIP);
    comeBack();
    await expect.element(treeRow("甲二")).toBeVisible();
    await openRow("甲二");
    expect(folded()).toEqual([]);
  });

  test("a callout is as it is written, however it was left", async () => {
    const text = "# 旅行\n> [!info]- 住宿\n> 湖邊\n\n> [!info]+ 交通\n> 火車";
    await openAppOn(notes({ ...FILES, "甲.md": text }), "/n/甲.md");
    await userEvent.click(page.getByRole("button", { name: "住宿" }));
    await userEvent.click(page.getByRole("button", { name: "交通" }));
    expect([isSeen("火車"), isSeen("湖邊")]).toEqual([false, true]);
    await openRow("乙");
    await openRow("甲");
    expect([isSeen("火車"), isSeen("湖邊")]).toEqual([true, false]);
  });

  test("nothing a note says is kept, and what cannot be read is as nothing kept", async () => {
    const vault = notes();
    await openAppOn(vault, "/n/甲.md");
    await press("交通");
    await openRow("乙");
    const key = "kushi-note-folds:筆記庫";
    expect(localStorage.getItem(key)).toContain("甲.md");
    expect(localStorage.getItem(key)).not.toContain("交通");
    localStorage.setItem(key, "{");
    await openRow("甲");
    expect(folded()).toEqual([]);
    await press("行李");
    expect(folded()).toEqual(["行李"]);
  });

  test("with storage refused, notes open and fold all the same", async () => {
    const refused = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      // oxlint-disable-next-line kushi/no-throw -- simulates blocked site data
      throw new DOMException("blocked", "SecurityError");
    });
    onTestFinished(() => refused.mockRestore());
    const vault = notes();
    await openAppOn(vault, "/n/甲.md");
    await press("交通");
    await openRow("乙");
    await openRow("甲");
    expect(folded()).toEqual(["交通"]);
    await again(vault);
    expect(folded()).toEqual([]);
  });
});

test("in two panes each folds on its own, and what the pane in use had is kept", async () => {
  const vault = notes();
  await openAppOn(vault, "/n/甲.md");
  await press("交通");
  await splitRight();
  expect(folded(1)).toEqual(["交通"]);
  await press("行李", 1);
  expect(folded(0)).toEqual(["交通"]);
  await clickAtEnd(1, 0);
  await again(vault);
  expect(folded(0)).toEqual(["交通", "行李"]);
});

test("a task's description is folded as it was, on its page and in its row", async () => {
  const task = storedTask("訂旅館", {
    day: "2026-12-23",
    description: "## 車站\n近的\n## 湖邊\n安靜",
  });
  const vault = vaultOf({ ".kushi/tasks.json": tasksFileText([task]) });
  const toggleOf = (name: string) =>
    page.getByRole("textbox", { name: "說明" }).getByRole("button", { name, exact: true });
  await openAppOn(vault);
  await userEvent.click(page.getByRole("button", { name: /^訂旅館，/ }));
  await userEvent.click(toggleOf("車站"));
  window.dispatchEvent(new Event("pagehide"));
  unmountApps();
  await openAppOn(vault);
  await userEvent.click(page.getByRole("button", { name: /^訂旅館，/ }));
  await expect.element(toggleOf("車站")).toHaveAttribute("aria-expanded", "false");
  await expect.element(toggleOf("湖邊")).toHaveAttribute("aria-expanded", "true");
});

describe("a description with its last section folded", () => {
  const description = "開頭\n## 車站\n近的";
  const text = () => page.getByRole("textbox", { name: "說明" });
  const toggleOf = () => text().getByRole("button", { name: "車站", exact: true });

  test("stays so as a press under the text takes the caret to the end of what is shown", async () => {
    const task = storedTask("訂旅館", { day: "2026-12-23", description });
    await openAppOn(vaultOf({ ".kushi/tasks.json": tasksFileText([task]) }));
    await userEvent.click(page.getByRole("button", { name: /^訂旅館，/ }));
    await userEvent.click(toggleOf());
    const host = text().element().closest<HTMLElement>(".task-description") ?? panic("no host");
    host.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    await expect.element(text()).toHaveFocus();
    await userEvent.keyboard("旁");
    await expect.poll(() => text().element().textContent).toContain("車站旁");
    await expect
      .element(text().getByRole("button", { name: "車站旁" }))
      .toHaveAttribute("aria-expanded", "false");
  });

  test("folds beside a subtask being edited, without being edited itself", async () => {
    const task = storedTask("訂旅館", { day: "2026-12-23", description });
    const subtask = storedTask("付訂金", { parent: task.id });
    await openAppOn(vaultOf({ ".kushi/tasks.json": tasksFileText([task, subtask]) }));
    await userEvent.click(page.getByRole("button", { name: /^訂旅館，/ }));
    await userEvent.click(page.getByRole("button", { name: /^付訂金/ }));
    const shownText = () =>
      document.querySelector<HTMLElement>(".task-description-shown") ?? panic("not only shown");
    const chevron = () => shownText().querySelector("button") ?? panic("no chevron");
    await userEvent.click(chevron());
    await expect.poll(() => chevron().ariaExpanded).toBe("false");
    chevron().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => chevron().ariaExpanded).toBe("true");
  });
});

describe("the commands", () => {
  const menu = () => page.getByRole("button", { name: "這篇筆記的選單" });
  const inMenu = (name: string) => page.getByRole("menuitem", { name, exact: true });
  const commandsListed = async () => {
    await openCommandPalette();
    const rows = paletteRows();
    await userEvent.keyboard("{Escape}");
    return ["全部收合", "全部展開", "收合或展開這一節"].filter((name) =>
      rows.some((row) => row?.includes(name)),
    );
  };

  test("全部收合 folds every heading and no list; 全部展開 opens both, and neither a callout", async () => {
    const text = `${TRIP}\n# 別的\n> [!info]- 住宿\n> 湖邊\n\n> [!info]+ 交通工具\n> 火車`;
    await openAppOn(notes({ ...FILES, "甲.md": text }), "/n/甲.md");
    await userEvent.click(menu());
    await userEvent.click(inMenu("全部收合"));
    expect(folded()).toEqual(["旅行", "交通", "租車", "行李", "別的"]);
    await press("旅行");
    await press("行李");
    expect(isSeen("外套")).toBe(true);
    await press("衣服");
    await userEvent.click(menu());
    await userEvent.click(inMenu("全部展開"));
    expect(folded()).toEqual([]);
    expect([isSeen("火車"), isSeen("湖邊")]).toEqual([true, false]);
  });

  test("on a phone they are in the menu from the bottom", async () => {
    await showOnPhone();
    await openAppOn(notes(), "/n/甲.md");
    await userEvent.click(page.getByRole("button", { name: "更多" }));
    await userEvent.click(inMenu("全部收合"));
    await expect.poll(() => folded()).toEqual(["旅行", "交通", "租車", "行李"]);
  });

  test("are not there in a note where nothing folds, and are once something does", async () => {
    await openAppOn(notes({ ...FILES, "甲.md": "寫\n> [!info]- 住宿\n> 湖邊" }), "/n/甲.md");
    expect(await commandsListed()).toEqual([]);
    await userEvent.click(menu());
    await expect.element(inMenu("改名")).toBeVisible();
    expect(inMenu("全部收合").query()).toBeNull();
    await userEvent.keyboard("{Escape}");
    await clickAtEnd(0, 0);
    await userEvent.keyboard("{Enter}- 一{Enter}{Tab}二");
    expect(await commandsListed()).toEqual(["全部收合", "全部展開", "收合或展開這一節"]);
    // The top bar comes back with the mouse.
    await userEvent.hover(line("二"));
    await userEvent.click(menu());
    await expect.element(inMenu("全部收合")).toBeVisible();
    await expect.element(inMenu("全部展開")).toBeVisible();
    expect(inMenu("收合或展開這一節").query()).toBeNull();
  });

  test("收合或展開這一節 folds the item or the heading the caret is in, and opens it again", async () => {
    await openAppOn(notes(), "/n/甲.md");
    await clickAtEnd(0, 8);
    await runInPalette("收合或展開這一節");
    expect(folded()).toEqual(["衣服"]);
    await expect.poll(() => document.activeElement).toBe(editorAt(0));
    await runInPalette("收合或展開這一節");
    expect(folded()).toEqual([]);
    await clickAtEnd(0, 3);
    await runInPalette("收合或展開這一節");
    expect(folded()).toEqual(["交通"]);
    // The caret is at the end of what stays.
    await userEvent.keyboard("費");
    expect(linesIn(0)[2]).toContain("交通費");
  });

  test("全部收合 takes a caret in what it hides to the heading that stays", async () => {
    await openAppOn(notes(), "/n/甲.md");
    await clickAtEnd(0, 5);
    await runInPalette("全部收合");
    await expect.poll(() => document.activeElement).toBe(editorAt(0));
    await userEvent.keyboard("記");
    expect(linesIn(0)[0]).toContain("旅行記");
    expect(folded()).toEqual(["旅行記", "交通", "租車", "行李"]);
  });
});
