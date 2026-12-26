// What the dialog asking before a delete says of the tasks and the canvases
// (白板) that use what would go. What counts as using it is for
// canvases-using.test.ts and tasks-using.test.ts, in Node; the notes linking
// there are for delete-links.test.tsx.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, middleOf, openCanvas, vaultWith } from "./canvas-testing.ts";
import { settled } from "./canvas/snapshot.ts";
import { askToDelete, dialog, dialogButton } from "./delete-testing.ts";
import { openAppOn, storedTask, type StoredTask, tasksFileText } from "./tasks/testing.ts";
import {
  canBeTapped,
  renderApp,
  runInPalette,
  showFileTreeIn,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";

beforeEach(() => showFileTreeIn("筆記庫"));

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

type Files = Parameters<typeof createMemoryVault>[0]["files"];

const card = (id: string, node: object) => ({ id, x: 0, y: 0, width: 200, height: 120, ...node });
const boardOf = (...nodes: readonly object[]) =>
  JSON.stringify({ nodes: nodes.map((node, index) => card(`${index}`, node)), edges: [] });
/** A canvas with the file at `file` on it. */
const showing = (file: string) => boardOf({ type: "file", file });

const vaultOf = (
  files: Files,
  tasks: readonly StoredTask[] = [],
  folders: readonly string[] = [],
): MemoryVault =>
  createMemoryVault({
    name: "筆記庫",
    files: { ...(tasks.length === 0 ? {} : { [taskStorePath]: tasksFileText(tasks) }), ...files },
    folders,
  });

const openAsking = async (vault: MemoryVault, name: string) => {
  await renderApp("/", fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await askToDelete(name);
};

/** What the check says, once it is done: each kind's sentence and what it lists. */
const found = async () => {
  await expect.element(dialogButton("刪除")).toBeEnabled();
  return Array.from(document.querySelectorAll("dialog .delete-dialog-uses"), (kind) => [
    kind.querySelector("p")?.textContent,
    ...Array.from(kind.querySelectorAll("li"), (item) => item.textContent),
  ]);
};
const statusText = () => dialog().getByRole("status").query()?.textContent ?? "";

describe("the canvases using a file about to be deleted", () => {
  test.each([
    ["茶", { type: "file", file: "札記/茶.md" }],
    ["茶", { type: "text", text: "見 [[茶]]" }],
    ["杯子.png", { type: "group", background: "札記/杯子.png" }],
  ])("are listed with their folders, without .canvas: %s", async (name, node) => {
    const files = { "札記/茶.md": "", "札記/杯子.png": new Uint8Array([1]) };
    const vault = vaultOf({ ...files, "規劃/今年.canvas": boardOf(node), "空的.canvas": "" });
    await renderApp("/", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await userEvent.click(page.getByRole("treeitem", { name: "札記", exact: true }));
    await askToDelete(name);
    expect(await found()).toEqual([
      ["有 1 個 Canvas 用到它，刪除後會找不到這個檔案：", "規劃/今年"],
    ]);
  });

  test("what is on screen counts, not what the file still has", async () => {
    const vault = vaultWith(boardOf({ type: "text", text: "" }), { "札記.md": "", "茶.md": "" });
    await openCanvas(vault, { place: { x: -100, y: -100, zoom: 1 } });
    const { x, y } = middleOf("0");
    await mouse.click(x, y);
    await mouse.click(x, y);
    await settled();
    await userEvent.keyboard("見 [[[[茶]] ");
    await askToDelete("茶");
    expect(vault.textOf(BOARD_PATH)).not.toContain("茶");
    expect(await found()).toEqual([["有 1 個 Canvas 用到它，刪除後會找不到這個檔案：", "圖/板"]]);
  });

  test("one that is no canvas, not text or out of reach is said not to be checked", async () => {
    const vault = vaultOf({
      "茶.md": "",
      "壞的.canvas": '{"nodes":[',
      "位元組.canvas": new Uint8Array([0xff, 0xfe, 0xe9]),
      "讀不到.canvas": "",
    });
    const refusing: MemoryVault = {
      ...vault,
      readNote: async (path) =>
        path === "讀不到.canvas" ? err(new VaultAccessFailed("offline")) : vault.readNote(path),
    };
    await openAsking(refusing, "茶");
    await expect.poll(statusText).toBe("有 3 個 Canvas 讀不到或讀不懂，沒有檢查。");
    await expect.element(dialogButton("刪除")).toBeEnabled();
  });
});

describe("the tasks using what is about to be deleted", () => {
  const KITCHEN = { "專案/廚房/README.md": "", "專案/廚房/估價.md": "" };

  test("those linked to the folder, done and cancelled ones marked, no deleted one", async () => {
    const folder = "專案/廚房";
    const tasks = [
      storedTask("整修廚房", { folder, status: "done" }),
      storedTask("換水槽", { folder, status: "cancelled" }),
      storedTask("刪掉的", { folder, deleted: true }),
      storedTask("找師傅", { description: "[[估價]]" }),
    ];
    const vault = vaultOf(KITCHEN, tasks);
    await renderApp("/", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await userEvent.click(page.getByRole("treeitem", { name: "專案", exact: true }));
    await askToDelete("廚房");
    expect(await found()).toEqual([
      [
        "有 2 個任務連結這個目錄，刪除後任務會找不到目錄和說明：",
        "整修廚房（已完成）",
        "換水槽（已取消）",
      ],
      ["有 1 個任務的說明連到裡面的檔案，刪除後這些連結會找不到檔案：", "找師傅"],
    ]);
  });

  test("one linked to a folder inside it", async () => {
    await openAsking(vaultOf(KITCHEN, [storedTask("整修廚房", { folder: "專案/廚房" })]), "專案");
    expect(await found()).toEqual([
      ["有 1 個任務連結裡面的目錄，刪除後任務會找不到目錄和說明：", "整修廚房"],
    ]);
  });

  test("one linked to a folder with nothing in it", async () => {
    await openAsking(vaultOf({}, [storedTask("搬家", { folder: "搬家" })], ["搬家"]), "搬家");
    expect(await found()).toEqual([
      ["有 1 個任務連結這個目錄，刪除後任務會找不到目錄和說明：", "搬家"],
    ]);
  });

  test("one whose main note goes alone, or whose description links to it", async () => {
    const tasks = [
      storedTask("找師傅", { description: "[說明](廚房/README.md)" }),
      storedTask("整修廚房", { folder: "廚房" }),
    ];
    await renderApp(
      "/n/廚房/README.md",
      fakeVaultSource({
        start: { _tag: "Ready", vault: vaultOf({ "廚房/README.md": "" }, tasks) },
      }),
    );
    await expect.element(page.getByRole("button", { name: "這篇筆記的選單" })).toBeVisible();
    await runInPalette("刪除");
    expect(await found()).toEqual([
      ["它是這個任務的主筆記，刪除後任務會找不到主筆記：", "整修廚房"],
      ["有 1 個任務的說明連到它，刪除後這些連結會找不到檔案：", "找師傅"],
    ]);
  });

  test("what is typed in a description counts before it is kept", async () => {
    const settings = JSON.stringify({
      version: 1,
      changedAt: "2026-12-20T09:00:00.000Z",
      dailyNotes: { folder: "日記" },
    });
    const files = { "日記/2026/2026-12-23.md": "", ".kushi/settings.json": settings };
    const vault = vaultOf(files, [storedTask("買茶", { day: "2026-12-23" })]);
    await openAppOn(vault, "/n/日記/2026/2026-12-23.md");
    await userEvent.click(page.getByRole("button", { name: /^買茶，/u }));
    await userEvent.keyboard("{Tab}看 [[[[2026-12-23]] ");
    // Nothing pressed outside the task: it goes on being edited.
    await runInPalette("刪除");
    expect(await found()).toEqual([
      ["有 1 個任務的說明連到它，刪除後這些連結會找不到檔案：", "買茶"],
    ]);
    expect(vault.textOf(taskStorePath)).not.toContain("[[");
  });

  test.each([
    ["cannot be read", undefined],
    ["is no tasks file", "{"],
  ])("a tasks file that %s is said not to be checked", async (_, text) => {
    const vault = vaultOf({ "茶.md": "", [taskStorePath]: text ?? "" });
    const refusing: MemoryVault = {
      ...vault,
      readNote: async (path) =>
        path === taskStorePath && text === undefined
          ? err(new VaultAccessFailed("offline"))
          : vault.readNote(path),
    };
    await openAsking(refusing, "茶");
    await expect.poll(statusText).toBe("任務讀不到，沒有檢查。");
    await expect.element(dialogButton("刪除")).toBeEnabled();
  });
});

describe("tasks, notes and canvases together", () => {
  /** 廚房, used by `count` of each kind. */
  const usedBy = (count: number) => {
    const each = Array.from({ length: count }, (_, index) => index + 1);
    return vaultOf(
      {
        "廚房/估價.md": "",
        "廚房/裡面.canvas": showing("廚房/估價.md"),
        ...Object.fromEntries(each.map((n) => [`日記/${n}.md`, "[[估價]]"])),
        ...Object.fromEntries(each.map((n) => [`規劃/${n}.canvas`, showing("廚房/估價.md")])),
      },
      each.map((n) => storedTask(`任務 ${n}`, { folder: "廚房" })),
    );
  };

  test("each kind on its own, at most 5, the rest counted; a canvas that goes too left out", async () => {
    await openAsking(usedBy(7), "廚房");
    const five = [1, 2, 3, 4, 5];
    expect(await found()).toEqual([
      [
        "有 7 個任務連結這個目錄，刪除後任務會找不到目錄和說明：",
        ...five.map((n) => `任務 ${n}`),
        "還有 2 個",
      ],
      ["目錄外有 7 篇筆記連到裡面的檔案：", ...five.map((n) => `日記/${n}`), "還有 2 篇"],
      ["目錄外有 7 個 Canvas 用到裡面的檔案：", ...five.map((n) => `規劃/${n}`), "還有 2 個"],
    ]);
  });

  test("5 tasks in all, but one at least of each that loses something else", async () => {
    const each = [1, 2, 3, 4, 5, 6];
    const vault = vaultOf({ "廚房/估價.md": "" }, [
      ...each.map((n) => storedTask(`任務 ${n}`, { folder: "廚房" })),
      storedTask("找師傅", { description: "[[估價]]" }),
      storedTask("買磁磚", { description: "[[估價]]" }),
    ]);
    await openAsking(vault, "廚房");
    expect(await found()).toEqual([
      [
        "有 6 個任務連結這個目錄，刪除後任務會找不到目錄和說明：",
        ...[1, 2, 3, 4].map((n) => `任務 ${n}`),
        "還有 2 個",
      ],
      ["有 2 個任務的說明連到裡面的檔案，刪除後這些連結會找不到檔案：", "找師傅", "還有 1 個"],
    ]);
  });

  test("deleting changes neither the canvas nor the tasks", async () => {
    const vault = usedBy(1);
    const texts = () => [vault.textOf(taskStorePath), vault.textOf("規劃/1.canvas")];
    const before = texts();
    await openAsking(vault, "廚房");
    await found();
    await userEvent.click(dialogButton("刪除"));
    await expect.poll(() => vault.textOf("廚房/估價.md")).toBeUndefined();
    await expect.poll(() => textsOf(".notice-text")).toHaveLength(1);
    expect(texts()).toEqual(before);
  });

  test("with none, only a screen reader is told", async () => {
    await openAsking(vaultOf({ "茶.md": "", "別的.canvas": "" }, [storedTask("買茶")]), "茶");
    expect(await found()).toEqual([]);
    expect(statusText()).toBe("沒有任務、筆記或 Canvas 用到它。");
    expect(document.querySelector(".dialog-warning")).toBeNull();
  });

  test("on a small phone, 刪除 and 取消 are in reach however much is listed", async () => {
    await showOnPhone(320, 480);
    const vault = usedBy(7);
    await renderApp("/f/廚房", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await userEvent.click(page.getByRole("button", { name: "這個目錄的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除/u }));
    expect(await found()).toHaveLength(3);
    for (const name of ["刪除", "取消"] as const) {
      expect(canBeTapped(dialogButton(name).element())).toBe(true);
    }
    const last = Array.from(document.querySelectorAll(".delete-dialog-uses li")).at(-1);
    last?.scrollIntoView({ block: "nearest" });
    expect(last !== undefined && canBeTapped(last)).toBe(true);
  });
});
