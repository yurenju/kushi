// 復原 on the notice of a rename or a move: what moved goes back, the links
// with it, in a folder on this computer.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { ChangedOutside, VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { openAppOn, storedFile, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { mouse } from "../editor/view/testing.ts";
import { addressOf, renderApp, showFileTreeIn, unmountApps } from "./testing.tsx";

// These tests work in the file tree, which the sidebar shows once chosen.
beforeEach(() => showFileTreeIn("筆記庫"));

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const ready = (vault: MemoryVault) => fakeVaultSource({ start: { _tag: "Ready", vault } });
const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
/** What the notices say, without their buttons. */
const noticeText = () =>
  Array.from(document.querySelectorAll(".notice-text"), (notice) => notice.textContent).join("");
const buttons = () =>
  Array.from(document.querySelectorAll(".notice-actions button"), (button) => button.textContent);
const undoButton = () => page.getByRole("status").getByRole("button", { name: "復原" });
const tryAgain = () => page.getByRole("status").getByRole("button", { name: "再試一次" });
const editor = () =>
  document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor on screen");
const editorText = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");

const rename = async (name: string, to: string) => {
  await userEvent.click(row(name));
  await userEvent.keyboard(`{F2}${to}{Enter}`);
};
/** Moves the row named `name` to the folder typed. */
const move = async (name: string, folder: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "搬移到…" }));
  await expect.element(page.getByRole("dialog").getByRole("combobox")).toHaveFocus();
  await userEvent.keyboard(`${folder}{Enter}`);
};

/** Typing in a note hides notices until the mouse moves. */
const moveMouse = async () => {
  await mouse.move(600, 300);
  await mouse.move(640, 340);
};

const CANVAS = JSON.stringify({
  nodes: [{ id: "a", type: "file", file: "想法.md", x: 0, y: 0, width: 200, height: 100 }],
  edges: [],
});
const notes = () =>
  createMemoryVault({
    name: "筆記庫",
    files: {
      "想法.md": "想\n",
      "日記/週一.md": "[[想法|點子]]\n",
      "日記/週二.md": "",
      "專案/計畫.md": "[[想法]]\n",
      "白板.canvas": CANVAS,
    },
    folders: ["封存"],
  });

describe("what the notice says", () => {
  test("the new name, then the links; 復原 with it", async () => {
    await renderApp("/", ready(notes()));
    await rename("想法", "靈感");
    await expect.poll(noticeText).toBe("已改名為「靈感」。更新了 2 篇筆記和 1 個 Canvas 的連結。");
    expect(buttons()).toEqual(["復原"]);
  });

  test("the folder it is in now, or the top; nothing of links when none changed", async () => {
    await renderApp("/", ready(notes()));
    await userEvent.click(row("日記"));
    await move("週二", "封存");
    await expect.poll(noticeText).toBe("已搬移到「封存」。");
    await move("週二", "/");
    await expect.poll(noticeText).toBe("已搬移到最上層。");
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("已搬回「封存」。");
    expect(buttons()).toEqual([]);
  });

  test("links that could not be written: 復原 before 關閉", async () => {
    const vault = notes();
    let isFailing = true;
    await renderApp(
      "/",
      ready({
        ...vault,
        writeNote: async (path, text, expected) =>
          isFailing && path === "日記/週一.md"
            ? err(new VaultAccessFailed("no"))
            : vault.writeNote(path, text, expected),
      }),
    );
    await rename("想法", "靈感");
    await expect
      .poll(noticeText)
      .toBe("已改名為「靈感」。更新了 1 篇筆記和 1 個 Canvas 的連結，這 1 篇筆記的連結沒有更新：");
    expect(buttons()).toEqual(["復原", "關閉"]);
    isFailing = false;
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("已改回「想法」。");
    expect(vault.textOf("日記/週一.md")).toBe("[[想法|點子]]\n");
    expect(vault.textOf("專案/計畫.md")).toBe("[[想法]]\n");
  });

  test("the first name given to a new note: none, and with links to it no 復原", async () => {
    const vault = notes();
    const { router } = await renderApp("/", ready(vault));
    const nameField = () => page.getByRole("textbox", { name: "筆記名稱" });
    const newNote = async (name: string) => {
      await userEvent.click(row("封存"), { button: "right" });
      await userEvent.click(page.getByRole("menuitem", { name: "新增筆記" }));
      await expect.element(nameField()).toHaveFocus();
      await userEvent.keyboard(`${name}{Enter}`);
      await expect.poll(() => addressOf(router)).toBe(`/n/封存/${name}.md`);
      await moveMouse();
    };
    await newNote("甲");
    await expect.element(row("甲")).toBeVisible();
    expect(noticeText()).toBe("");
    // From then on it is a note like any other.
    await rename("甲", "乙");
    await expect.poll(noticeText).toBe("已改名為「乙」。");
    expect(buttons()).toEqual(["復原"]);
    vault.writeOutside("日記/週二.md", "[[未命名]]\n");
    await newNote("丙");
    await expect.poll(noticeText).toBe("已改名為「丙」。更新了 1 篇筆記的連結。");
    expect(buttons()).toEqual([]);
  });
});

describe("復原", () => {
  test("a note renamed: its name, every link, the page and its address go back, what was typed since stays", async () => {
    const clock = createManualClock();
    const vault = notes();
    const { router } = await renderApp("/n/想法.md", ready(vault), { clock });
    await expect.poll(editorText).toBe("想\n");
    await rename("想法", "靈感");
    await expect.poll(() => addressOf(router)).toBe("/n/靈感.md");
    await expect.element(undoButton()).toBeVisible();
    await userEvent.click(editor());
    await userEvent.keyboard("{ControlOrMeta>}{Home}{/ControlOrMeta}新");
    await moveMouse();

    await userEvent.click(undoButton());

    await expect.poll(noticeText).toBe("已改回「想法」。");
    await expect.poll(() => addressOf(router)).toBe("/n/想法.md");
    expect(vault.textOf("靈感.md")).toBeUndefined();
    expect(vault.textOf("日記/週一.md")).toBe("[[想法|點子]]\n");
    expect(vault.textOf("白板.canvas")).toBe(CANVAS);
    expect(vault.textOf("想法.md")).toBe("新想\n");
    // In the note, undo takes back what was typed, and only that.
    await userEvent.click(editor());
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(editorText).toBe("想\n");
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    clock.advance(5_000);
    await expect.poll(() => vault.textOf("想法.md")).toBe("想\n");
    expect(addressOf(router)).toBe("/n/想法.md");
  });

  test("the links in tasks' descriptions go back too", async () => {
    const { vault } = await openAppOn(
      vaultOf({
        "茶.md": "",
        [taskStorePath]: tasksFileText([storedTask("買茶", { description: "看 [[茶]]" })]),
      }),
    );
    const described = () => storedFile(vault).tasks[0]?.description;
    await rename("茶", "紅茶");
    await expect.poll(noticeText).toBe("已改名為「紅茶」。更新了 1 個任務說明裡的連結。");
    expect(described()).toBe("看 [[紅茶]]");
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("已改回「茶」。");
    expect(described()).toBe("看 [[茶]]");
  });

  test("a folder moved: all in it goes back, what was put in since too", async () => {
    const vault = notes();
    await renderApp("/", ready(vault));
    await move("專案", "封存");
    await expect.poll(noticeText).toBe("已搬移到「封存」。");
    vault.writeOutside("封存/專案/後來.md", "後來\n");

    await userEvent.click(undoButton());

    await expect.poll(noticeText).toBe("已搬回最上層。");
    expect(vault.textOf("專案/計畫.md")).toBe("[[想法]]\n");
    expect(vault.textOf("專案/後來.md")).toBe("後來\n");
    await expect.element(row("封存")).toBeVisible();
  });

  test("a folder left behind for a file Kushi does not list (.DS_Store) is not in the way", async () => {
    const vault = notes();
    vault.writeOutside("專案/.DS_Store", "x");
    await renderApp("/", ready(vault));
    await rename("專案", "計畫們");
    await expect.poll(noticeText).toBe("已改名為「計畫們」。");
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("已改回「專案」。");
    expect(vault.textOf("專案/計畫.md")).toBe("[[想法]]\n");
  });

  test("a folder open in the tree stays open, and the note list stays narrowed to it", async () => {
    const filter = "kushi-filter-folder:筆記庫";
    localStorage.setItem(filter, "日記");
    await renderApp("/", ready(notes()));
    await userEvent.click(row("日記"));
    await expect.element(row("週一")).toBeVisible();
    await userEvent.keyboard("{F2}日誌{Enter}");
    await expect.poll(noticeText).toBe("已改名為「日誌」。");
    expect(localStorage.getItem(filter)).toBe("日誌");
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("已改回「日記」。");
    await expect.element(row("日記")).toHaveAttribute("aria-expanded", "true");
    await expect.element(row("週一")).toBeVisible();
    expect(localStorage.getItem(filter)).toBe("日記");
  });

  test("its folder gone meanwhile is made again", async () => {
    const vault = createMemoryVault({
      name: "筆記庫",
      files: { "舊/想法.md": "想\n" },
      folders: ["封存"],
    });
    await renderApp("/", ready(vault));
    await userEvent.click(row("舊"));
    await move("想法", "封存");
    await expect.poll(noticeText).toBe("已搬移到「封存」。");
    await vault.removeEmptyFolder(notePath("舊"));
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("已搬回「舊」。");
    expect(vault.textOf("舊/想法.md")).toBe("想\n");
  });

  test("once pressed it says it is going on, with no button to press again", async () => {
    const vault = notes();
    let held: (() => void) | undefined;
    let isHolding = false;
    await renderApp(
      "/",
      ready({
        ...vault,
        moveFile: async (from, to, version) => {
          if (isHolding) await new Promise<void>((resolve) => (held = resolve));
          return vault.moveFile(from, to, version);
        },
      }),
    );
    await rename("想法", "靈感");
    await expect.element(undoButton()).toBeVisible();
    isHolding = true;
    await userEvent.click(undoButton());
    await expect.poll(() => held !== undefined).toBe(true);
    expect(buttons()).toEqual([]);
    expect(noticeText()).toMatch(/^正在/);
    held?.();
    await expect.poll(noticeText).toBe("已改回「想法」。");
  });
});

describe("復原 that cannot be done changes nothing and says why", () => {
  test("something has the old name: not written over; tried again once it is gone", async () => {
    const vault = notes();
    await renderApp("/", ready(vault));
    await rename("想法", "靈感");
    await expect.element(undoButton()).toBeVisible();
    vault.writeOutside("想法.md", "別的\n");
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("「靈感」沒有改回「想法」。原來的位置已經有別的東西。");
    expect(buttons()).toEqual(["再試一次", "關閉"]);
    expect(vault.textOf("想法.md")).toBe("別的\n");
    expect(vault.textOf("日記/週一.md")).toBe("[[靈感|點子]]\n");
    vault.deleteOutside("想法.md");
    await userEvent.click(tryAgain());
    await expect.poll(noticeText).toBe("已改回「想法」。");
    expect(vault.textOf("日記/週一.md")).toBe("[[想法|點子]]\n");
  });

  test("it is not there any more: nothing to try again", async () => {
    const vault = notes();
    await renderApp("/", ready(vault));
    await move("想法", "封存");
    await expect.element(undoButton()).toBeVisible();
    vault.deleteOutside("封存/想法.md");
    await userEvent.click(undoButton());
    await expect.poll(noticeText).toBe("「想法」沒有搬回去。找不到它，可能被刪除或移動了。");
    expect(buttons()).toEqual(["關閉"]);
  });

  test("something else has its path by now: that is left alone", async () => {
    const vault = notes();
    await renderApp("/", ready(vault));
    await rename("想法", "靈感");
    await expect.element(undoButton()).toBeVisible();
    vault.deleteOutside("靈感.md");
    window.dispatchEvent(new Event("focus"));
    await expect.element(row("靈感")).not.toBeInTheDocument();
    vault.writeOutside("靈感.md", "別的\n");
    await userEvent.click(undoButton());
    await expect
      .poll(noticeText)
      .toContain("「靈感」沒有改回「想法」。找不到它，可能被刪除或移動了。");
    expect(vault.textOf("靈感.md")).toBe("別的\n");
    expect(vault.textOf("想法.md")).toBeUndefined();
  });

  test("a folder that stops partway says where, as any move does", async () => {
    const vault = createMemoryVault({
      name: "筆記庫",
      files: { "專案/第1章.md": "", "專案/第2章.md": "" },
      folders: ["封存"],
    });
    await renderApp(
      "/",
      ready({
        ...vault,
        moveFile: async (from, to, version) =>
          from === "封存/專案/第2章.md"
            ? err(new ChangedOutside(from))
            : vault.moveFile(from, to, version),
      }),
    );
    await move("專案", "封存");
    await expect.element(undoButton()).toBeVisible();
    await userEvent.click(undoButton());
    await expect
      .poll(noticeText)
      .toBe("「專案」只搬了一部分，「第2章」一直在別的地方被改，沒有搬過去。");
    expect(buttons()).toEqual(["關閉"]);
  });
});
