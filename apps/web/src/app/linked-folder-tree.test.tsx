// The folders tasks are linked to (連結目錄), in the file tree and on the
// phone layout's folder page: the box after each, which opens the main note.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import {
  addressOf,
  emulateTouchScreen,
  showFileTreeIn,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const FOLDER = "專案/陽台種菜";
const README = `${FOLDER}/README.md`;
const garden = (values: Parameters<typeof storedTask>[1] = {}) =>
  storedTask("把陽台變成菜園", { folder: FOLDER, ...values });
const vaultWith = (tasks = [garden()], files: Readonly<Record<string, string>> = {}) =>
  vaultOf({
    [README]: "為什麼\n",
    "專案/搬家/README.md": "",
    [taskStorePath]: tasksFileText(tasks),
    ...files,
  });
const heading = (name = "把陽台變成菜園") => page.getByRole("heading", { name, level: 1 });

describe("in the file tree", () => {
  beforeEach(() => showFileTreeIn("筆記庫"));

  const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
  const box = (state = "未完成") =>
    page.getByRole("tree").getByRole("button", { name: `把陽台變成菜園，${state}，打開主筆記` });
  const openTree = async (vault = vaultWith()) => {
    const app = await openAppOn(vault, "/");
    await userEvent.click(row("專案"));
    await expect.element(row("陽台種菜")).toBeVisible();
    return app;
  };

  test("the linked folder alone has a box after its name", async () => {
    await openTree();
    await expect.element(box()).toBeVisible();
    expect(document.querySelectorAll(".linked-task")).toHaveLength(1);
    await expect.element(row("陽台種菜")).toHaveAccessibleDescription(/把陽台變成菜園，未完成/);
    const name = row("陽台種菜").element().querySelector(".file-tree-name");
    const gap =
      box().element().getBoundingClientRect().left - (name?.getBoundingClientRect().right ?? 0);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(12);
    // The rows with one are as high as the others.
    expect(row("陽台種菜").element().getBoundingClientRect().height).toBe(
      row("搬家").element().getBoundingClientRect().height,
    );
  });

  test("the box opens the main note, the name still opens the folder", async () => {
    const { router } = await openTree();
    await userEvent.click(box());
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    await expect.element(heading()).toBeVisible();
    // Opening the note opened the folders above it, the click on the box did not close them.
    await expect.element(row("陽台種菜")).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(row("陽台種菜").getByText("陽台種菜"));
    await expect.element(row("陽台種菜")).toHaveAttribute("aria-expanded", "false");
    expect(addressOf(router)).toBe(`/n/${README}`);
  });

  test("the box follows the task: done, cancelled, renamed and unlinked", async () => {
    await openTree(vaultWith([garden({ status: "done" })]));
    await expect.element(box("已完成")).toBeVisible();
    await userEvent.click(box("已完成"));
    await userEvent.click(page.getByRole("main").getByRole("checkbox", { name: "把陽台變成菜園" }));
    await expect.element(box("未完成")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "標成已取消" }));
    await expect.element(box("已取消")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "取消連結目錄" }));
    await expect.poll(() => document.querySelector(".linked-task")).toBeNull();
  });

  test("Tab goes from the folder's row to its box, Enter opens the note, and the arrows still go through the rows", async () => {
    const { router } = await openTree();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(row("陽台種菜")).toHaveFocus();
    await userEvent.tab();
    await expect.element(box()).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(row("陽台種菜")).toHaveFocus();
    await expect.element(row("陽台種菜")).toHaveAttribute("aria-expanded", "false");
    await userEvent.tab();
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(row("專案")).toHaveFocus();
    // On another row, the box is no Tab stop.
    await expect.element(box()).toHaveAttribute("tabindex", "-1");
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
  });

  test("a folder with no main note has its task opened on the task page", async () => {
    const vault = vaultOf({
      "專案/空的.md": "",
      [`${FOLDER}/日照.md`]: "",
      [taskStorePath]: tasksFileText([garden()]),
    });
    await openTree(vault);
    await userEvent.click(
      page.getByRole("button", { name: "把陽台變成菜園，未完成，在任務頁打開" }),
    );
    await expect.element(page.getByText(/裡找不到 README\.md/)).toBeVisible();
  });
});

describe("on the folder page of the phone layout", () => {
  beforeEach(() => showOnPhone());

  const link = () => page.getByRole("link", { name: "陽台種菜，目錄", exact: true });
  const box = () => page.getByRole("button", { name: "把陽台變成菜園，未完成，打開主筆記" });

  test("the box opens the main note, the rest of the row the folder", async () => {
    const { router } = await openAppOn(vaultWith(), "/f/專案");
    const row =
      link().element().closest(".folder-page-row")?.getBoundingClientRect() ?? panic("no row");
    // Past the name and the box, the row is the folder's all the same.
    const at = document.elementFromPoint(row.right - 40, row.top + row.height / 2);
    expect(at).toBe(link().element());
    await userEvent.click(link());
    await expect.poll(() => addressOf(router)).toBe(`/f/${FOLDER}`);
    router.history.back();
    await userEvent.click(box());
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    await expect.element(heading()).toBeVisible();
  });

  test.runIf(inChromium)("the box is as large as a finger needs", async () => {
    await emulateTouchScreen();
    await openAppOn(vaultWith(), "/f/專案");
    await expect.element(box()).toBeVisible();
    const { width, height } = box().element().getBoundingClientRect();
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  });
});
