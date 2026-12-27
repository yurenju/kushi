// The page of a main note (主筆記): its task's title, day and subtasks above
// the note's text, and the folder's other files under it.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import {
  changesOf,
  clickLineBox,
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  addressOf,
  emulateTouchScreen,
  showFileTreeIn,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { editorText } from "./today-testing.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const FOLDER = "專案/陽台種菜";
const README = `${FOLDER}/README.md`;
const TEXT = "為什麼要種菜\n\n- [ ] 筆記裡的勾選框\n";
const garden = (values: Parameters<typeof storedTask>[1] = {}) =>
  storedTask("陽台種菜", { folder: FOLDER, ...values });
const withSubtasks = () => {
  const task = garden({ day: "2026-12-23" });
  const buy = storedTask("把東西買齊", { parent: task.id });
  return [
    task,
    buy,
    storedTask("量長寬", { parent: buy.id }),
    storedTask("決定種什麼", { parent: task.id, status: "done" }),
  ];
};
const vaultWith = (tasks = [garden()], files: Readonly<Record<string, string>> = {}) =>
  vaultOf({ [README]: TEXT, [taskStorePath]: tasksFileText(tasks), ...files });
const heading = (name = "陽台種菜") => page.getByRole("heading", { name, level: 1 });
const main = () => page.getByRole("main");
const save = async (clock: { readonly advance: (ms: number) => void }) => clock.advance(2_000);
const openMainNote = async (vault: MemoryVault = vaultWith()) => {
  const app = await openAppOn(vault, `/n/${README}`);
  await expect.element(heading()).toBeVisible();
  await expect.poll(editorText).toContain("為什麼要種菜");
  return app;
};
const top = (selector: string) =>
  document.querySelector(selector)?.getBoundingClientRect().top ?? Number.NaN;

describe("the page", () => {
  test("has the title, the day, the subtasks, the text and the folder's files, from the top down", async () => {
    await openMainNote(vaultWith(withSubtasks(), { [`${FOLDER}/日照.md`]: "" }));
    const order = [
      ".main-note-top h1",
      ".main-note-about .task-date",
      ".main-note-top .subtasks",
      ".kushi-editor-text",
      ".main-note-files",
    ].map(top);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    await expect.element(main().getByRole("checkbox", { name: "陽台種菜" })).toBeVisible();
    expect(textsOf(".main-note-top .task-group-head")).toEqual(["子任務2"]);
    expect(textsOf(".main-note-top .task-title")).toEqual(["把東西買齊", "量長寬"]);
    // As above any heading of a section.
    const date = document.querySelector(".main-note-about")?.getBoundingClientRect();
    expect(top(".main-note-top .task-group-head") - (date?.bottom ?? 0)).toBeCloseTo(28);
    // No name of the note: it is called as its task, and the path says the folders.
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).not.toBeInTheDocument();
    expect(textsOf(".breadcrumb-path li").map((text) => text?.replaceAll(/[ /]/g, ""))).toEqual([
      "專案",
      "陽台種菜",
    ]);
  });

  test("is the same from the file tree", async () => {
    showFileTreeIn("筆記庫");
    await openAppOn(vaultWith());
    for (const name of ["專案", "陽台種菜", "README"]) {
      await userEvent.click(page.getByRole("treeitem", { name, exact: true }));
    }
    await expect.element(heading()).toBeVisible();
    await expect.element(main().getByRole("textbox", { name: "新增子任務" })).toBeVisible();
  });

  test("with no subtasks has only the row that adds one, and no heading for them", async () => {
    const { vault, clock } = await openMainNote();
    expect(textsOf(".main-note-top h2")).toEqual([]);
    await userEvent.click(main().getByRole("textbox", { name: "新增子任務" }));
    await userEvent.keyboard("買土{Enter}");
    await expect.poll(() => textsOf(".main-note-top .task-title")).toEqual(["買土"]);
    expect(textsOf(".main-note-top h2")).toEqual(["子任務"]);
    await save(clock);
    await expect
      .poll(() => storedFile(vault).tasks[1]?.parent)
      .toBe(storedFile(vault).tasks[0]?.id);
  });

  test("a README that no task is linked to is as any other note", async () => {
    await openAppOn(vaultWith([garden({ folder: "別的" })]), `/n/${README}`);
    await expect
      .element(page.getByRole("textbox", { name: "筆記名稱" }))
      .toHaveTextContent("README");
    await expect.element(main().getByText("目錄裡的檔案")).not.toBeInTheDocument();
  });

  test("one deeper in the folder is not its main note", async () => {
    const deeper = `${FOLDER}/資料/README.md`;
    await openAppOn(vaultWith([garden()], { [deeper]: "" }), `/n/${deeper}`);
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeVisible();
  });
});

describe("the task on it", () => {
  test("its title changed, only the task has another: no file and no folder is renamed", async () => {
    const { vault, clock, router } = await openMainNote();
    await userEvent.click(main().getByRole("button", { name: "陽台種菜", exact: true }));
    await userEvent.keyboard("和香草{Enter}");
    await expect.element(heading("陽台種菜和香草")).toBeVisible();
    // Enter goes on to the text.
    await expect.poll(() => document.activeElement?.className).toContain("kushi-editor-text");
    await save(clock);
    await expect.poll(() => changesOf(vault, "陽台種菜")).toEqual([{ title: "陽台種菜和香草" }]);
    expect(vault.textOf(README)).toBe(TEXT);
    expect(addressOf(router)).toBe(`/n/${README}`);
  });

  test("↑ from the first row of the text goes to its title, Esc leaves that as it was", async () => {
    const { vault } = await openMainNote();
    await userEvent.click(main().getByText("為什麼要種菜"));
    await userEvent.keyboard("{Home}{ArrowUp}");
    await expect.element(main().getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
    await userEvent.keyboard("不要{Escape}");
    await expect.element(heading()).toBeVisible();
    expect(changesOf(vault, "陽台種菜")).toEqual([]);
  });

  test("done with subtasks still to do, it asks about them, and stays to be read and written", async () => {
    const { vault, clock } = await openMainNote(vaultWith(withSubtasks()));
    await userEvent.click(main().getByRole("checkbox", { name: "陽台種菜" }));
    await userEvent.click(page.getByRole("dialog").getByRole("button").last());
    await save(clock);
    await expect.poll(() => storedFile(vault).tasks[0]?.status).toBe("done");
    await expect.element(heading()).toBeVisible();
    const date = main().getByRole("button", { name: "今天完成，改「陽台種菜」的完成日期" });
    await userEvent.click(date);
    await userEvent.click(page.getByRole("menuitem", { name: /^昨天/ }));
    await expect
      .element(main().getByRole("button", { name: /完成，改「陽台種菜」的完成日期$/ }))
      .not.toHaveTextContent("今天");
  });

  test("its ⋯ unlinks it: the note is as any other then, its text as it was", async () => {
    const { vault } = await openMainNote();
    await userEvent.click(main().getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "取消連結目錄" }));
    await expect
      .element(page.getByRole("textbox", { name: "筆記名稱" }))
      .toHaveTextContent("README");
    expect(vault.textOf(README)).toBe(TEXT);
  });

  test("a description it was given since is shown, and moved in on asking, once", async () => {
    const { vault } = await openMainNote(vaultWith([garden({ description: "別處寫的說明" })]));
    await expect.element(main().getByText("別處寫的說明")).toBeVisible();
    expect(vault.textOf(README)).toBe(TEXT);
    await userEvent.click(main().getByRole("button", { name: "搬進主筆記" }));
    await expect.poll(() => changesOf(vault, "陽台種菜")).toEqual([{ description: "" }]);
    expect(vault.textOf(README)).toBe(`${TEXT}\n別處寫的說明\n`);
    await expect.poll(editorText).toContain("別處寫的說明");
    await expect
      .element(main().getByRole("button", { name: "搬進主筆記" }))
      .not.toBeInTheDocument();
  });

  test("while tasks cannot be changed it is only shown, with why; the note is still written", async () => {
    const vault = vaultWith([], {
      [taskStorePath]: tasksFileText([garden()], { version: 99 }),
    });
    const { clock } = await openMainNote(vault);
    await expect.element(main().getByText(/較新版本的 Kushi/)).toBeVisible();
    await expect
      .element(main().getByRole("button", { name: "這個任務的選單" }))
      .not.toBeInTheDocument();
    await userEvent.click(main().getByText("為什麼要種菜"));
    await userEvent.keyboard("{Home}還能寫。");
    await save(clock);
    await expect.poll(() => vault.textOf(README)).toBe(`還能寫。${TEXT}`);
  });
});

describe("a subtask on it", () => {
  test("in 已完成, a click on where it belongs opens the nearest there, the page's own task being open", async () => {
    const task = garden();
    const buy = storedTask("把東西買齊", { parent: task.id });
    await openMainNote(
      vaultWith([task, buy, storedTask("量長寬", { parent: buy.id, status: "done" })]),
    );
    await userEvent.click(main().getByRole("button", { name: "已完成 1" }));
    await userEvent.click(
      main().getByRole("button", { name: "屬於「陽台種菜 › 把東西買齊」，打開" }),
    );
    await expect
      .element(main().getByRole("textbox", { name: "任務的標題" }))
      .toHaveValue("把東西買齊");
  });

  test("done by its line in the text it stays where it was until the page is left", async () => {
    const task = garden();
    const buy = storedTask("買土", { parent: task.id });
    const { router } = await openMainNote(
      vaultWith([task, buy], { [README]: `${TEXT}- [ ] 買土 ^${buy.id}\n` }),
    );
    const box = main().getByRole("checkbox", { name: "買土" });
    await expect.element(box).toBeVisible();
    const lines = Array.from(document.querySelectorAll<HTMLElement>(".kushi-line"));
    await clickLineBox(
      lines.find((line) => line.textContent.includes("買土")) ?? panic("no such line"),
    );
    await expect.element(box).toBeChecked();
    await expect.element(main().getByRole("button", { name: /^已完成/ })).not.toBeInTheDocument();
    await router.navigate({ to: "/" });
    await router.navigate({ to: "/n/$", params: { _splat: README } });
    await expect.element(main().getByRole("button", { name: "已完成 1" })).toBeVisible();
  });
});

test("in a vault whose tasks file is broken, a README in a folder says so, and is any other note", async () => {
  const vault = vaultOf({ [README]: TEXT, "README.md": TEXT, [taskStorePath]: "{ 壞了" });
  const { router } = await openAppOn(vault, `/n/${README}`);
  await expect
    .element(
      main()
        .getByRole("alert")
        .getByText(/任務檔案/),
    )
    .toBeVisible();
  await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeVisible();
  // At the top of the vault it is no task's.
  await router.navigate({ to: "/n/$", params: { _splat: "README.md" } });
  await expect.element(main().getByRole("alert")).not.toBeInTheDocument();
  await router.navigate({ to: "/n/$", params: { _splat: README } });
  vault.writeOutside(taskStorePath, tasksFileText([garden()]));
  await userEvent.click(main().getByRole("button", { name: "再試一次" }));
  await expect.element(heading()).toBeVisible();
});

test("in one whose tasks cannot be had for now, a README says nothing of them", async () => {
  const vault = vaultWith();
  const { readNote } = vault;
  Object.assign(vault, {
    readNote: async (...args: Parameters<typeof readNote>) =>
      args[0] === taskStorePath ? err(new VaultAccessFailed("offline")) : readNote(...args),
  });
  await openAppOn(vault, `/n/${README}`);
  await expect.poll(editorText).toContain("為什麼要種菜");
  await expect.element(main().getByRole("alert")).not.toBeInTheDocument();
});

describe("the note's text", () => {
  test("a checkbox in it stays a line of the note, and makes no task", async () => {
    const { vault, clock } = await openMainNote();
    await userEvent.click(main().getByText("為什麼要種菜"));
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{End}，再打一點");
    await save(clock);
    await expect.poll(() => vault.textOf(README)).toContain("- [ ] 筆記裡的勾選框，再打一點\n");
    expect(storedFile(vault).tasks).toHaveLength(1);
  });

  test("selecting all of it and deleting it leaves the task, and undo brings only it back", async () => {
    const { vault, clock } = await openMainNote(vaultWith(withSubtasks()));
    const tasks = vault.textOf(taskStorePath);
    await userEvent.click(main().getByText("為什麼要種菜"));
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
    await expect.poll(editorText).not.toContain("種菜");
    await expect.element(heading()).toBeVisible();
    expect(textsOf(".main-note-top .task-title")).toEqual(["把東西買齊", "量長寬"]);
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(editorText).toContain("為什麼要種菜");
    await save(clock);
    expect(vault.textOf(README)).toBe(TEXT);
    expect(vault.textOf(taskStorePath)).toBe(tasks);
  });
});

describe("目錄裡的檔案", () => {
  test("lists what else is in the folder at every depth, says its subfolder, and opens it", async () => {
    const { router } = await openMainNote(
      vaultWith([garden()], {
        [`${FOLDER}/日照.md`]: "",
        [`${FOLDER}/資料/尺寸.xyz`]: "",
        [`${FOLDER}/.藏/a.md`]: "",
        "專案/陽台種菜二/別的.md": "",
      }),
    );
    expect(new Set(textsOf(".main-note-file-name"))).toEqual(new Set(["尺寸.xyz資料", "日照"]));
    await expect.element(main().getByRole("link", { name: /尺寸/ })).not.toBeInTheDocument();
    await userEvent.click(main().getByRole("link", { name: /^日照/ }));
    await expect.poll(() => addressOf(router)).toBe(`/n/${FOLDER}/日照.md`);
  });

  test("lists ten, then the rest on asking; nothing at all for none", async () => {
    const files = Object.fromEntries(
      Array.from({ length: 13 }, (_, index) => [`${FOLDER}/筆記${index}.md`, ""]),
    );
    await openMainNote(vaultWith([garden()], files));
    expect(textsOf(".main-note-file")).toHaveLength(10);
    await userEvent.click(main().getByRole("button", { name: "還有 3 個" }));
    expect(textsOf(".main-note-file")).toHaveLength(13);
    unmountApps();
    await openMainNote();
    await expect.element(main().getByText("目錄裡的檔案")).not.toBeInTheDocument();
  });
});

describe("in the phone layout", () => {
  test("a linked task's title opens the same page, subtasks and all; a subtask opens its page", async () => {
    await showOnPhone();
    const { router } = await openAppOn(vaultWith(withSubtasks()));
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    await expect.element(heading()).toBeVisible();
    expect(textsOf(".main-note-top .task-title")).toEqual(["把東西買齊", "量長寬"]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
    await userEvent.click(main().getByRole("button", { name: /^量長寬/ }));
    await expect.element(page.getByRole("heading", { name: "量長寬", level: 1 })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    await expect.element(main().getByRole("button", { name: /^量長寬/ })).toHaveFocus();
    await userEvent.click(main().getByRole("button", { name: "陽台種菜", exact: true }));
    await expect.element(main().getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  test("the note's ⋯ is of the task by its title", async () => {
    await showOnPhone();
    await openMainNote();
    await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
    const sheet = page.getByRole("dialog", { name: "這篇筆記的選單" });
    await expect.element(sheet.getByText("陽台種菜", { exact: true })).toBeVisible();
    await expect.element(sheet.getByText("README")).not.toBeInTheDocument();
  });

  test.runIf(inChromium)("its title is tall enough for a finger, and moves nothing", async () => {
    await showOnPhone();
    await openMainNote();
    const title = () => main().getByRole("button", { name: "陽台種菜", exact: true }).element();
    /** From the first row of the title to what is under it. */
    const gap = () => {
      const range = document.createRange();
      range.selectNodeContents(title());
      return top(".main-note-about") - range.getBoundingClientRect().top;
    };
    const before = gap();
    await emulateTouchScreen();
    expect(title().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(gap()).toBeCloseTo(before);
  });

  test("one whose folder is gone says so on its page, where it is linked again", async () => {
    await showOnPhone();
    await openAppOn(vaultWith([garden({ folder: "不見了" })]));
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await expect.element(main().getByText("找不到「不見了」")).toBeVisible();
    await userEvent.click(main().getByRole("button", { name: "重新選擇…" }));
    await expect.element(page.getByText("為「陽台種菜」建立目錄")).toBeVisible();
  });
});
