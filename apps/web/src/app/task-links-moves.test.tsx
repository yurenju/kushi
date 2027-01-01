// The links in the descriptions of tasks (任務的說明) when a file is renamed or
// moved: they go on pointing to it, whoever makes the move, in what is still
// being typed too; and the notice that says so.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedIn,
  storedTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { comeBack, showFileTreeIn, unmountApps } from "./testing.tsx";
import { notices } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";
import { compose, frame } from "./typing-testing.ts";
import { inChromium } from "../editor/view/testing.ts";

beforeEach(() => {
  showFileTreeIn("筆記庫");
  showFileTreeIn("日記本");
});
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
  localStorage.clear();
});

const TEA = notePath("札記/茶.md");
const RED = notePath("札記/紅茶.md");
const FILES = { [TEA]: "茶的內容\n", "札記/別的.md": "" };
const tasks = () => [
  storedTask("買茶", {
    description: "看 [[茶|那篇]]，還有 [筆記](札記/茶.md#泡法)\n`[[茶]]` 不算",
  }),
  storedTask("還書", { description: "[[別的]]" }),
  storedTask("泡茶", { status: "done", description: "![[茶]]" }),
  storedTask("喝茶", { deleted: true, description: "[[茶]]" }),
  storedTask("沒有說明的"),
];
const REWRITTEN = [
  "看 [[紅茶|那篇]]，還有 [筆記](札記/紅茶.md#泡法)\n`[[茶]]` 不算",
  "[[別的]]",
  "![[紅茶]]",
  "[[紅茶]]",
  undefined,
];

const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const rename = async (name: string, to: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
  await userEvent.keyboard(`{ControlOrMeta>}a{/ControlOrMeta}${to}{Enter}`);
};
/** The note 茶 renamed 紅茶 in the file tree. */
const renameTea = async () => {
  await userEvent.click(row("札記"));
  await rename("茶", "紅茶.md");
};

const titleOf = (title: string) =>
  page.getByRole("button", {
    name: new RegExp(`^${title}，(有說明，)?(有連結目錄，)?(修改標題|看說明)$`),
  });
const description = () => page.getByRole("textbox", { name: "說明" });
/** Opens the task and types at the end of its description. */
const write = async (title: string, typed: string) => {
  await userEvent.click(titleOf(title));
  await userEvent.keyboard("{Tab}");
  await expect.element(description()).toHaveFocus();
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${typed}`);
};
/** Ends the editing, which keeps what was typed. */
const leave = async () => {
  await userEvent.keyboard("{Escape}");
  await expect.element(description()).not.toBeInTheDocument();
};

describe("in local mode", () => {
  const descriptions = (vault: Parameters<typeof storedFile>[0]) =>
    storedFile(vault).tasks.map((task) => task.description);
  const open = async (text = tasksFileText(tasks()), files = {}) =>
    openAppOn(vaultOf({ ...FILES, ...files, [taskStorePath]: text }));

  test("a note renamed: the links to it follow, one change for each task that has one, and it is said", async () => {
    const { vault, clock } = await open();
    await expect.element(titleOf("買茶")).toBeVisible();
    await renameTea();
    await expect.poll(() => descriptions(vault)).toEqual(REWRITTEN);
    clock.advance(5_000);
    expect(storedFile(vault).tasks.map(({ changes }) => changes.length)).toEqual([2, 1, 2, 2, 1]);
    expect(changesOf(vault, "買茶")).toEqual([{ description: REWRITTEN[0] }]);
    await expect.poll(notices).toBe("已改名為「紅茶」。更新了 3 個任務說明裡的連結。復原");
  });

  test("notes and tasks both: one notice says both", async () => {
    await open(undefined, { "a.md": "[[茶]]" });
    await expect.element(titleOf("買茶")).toBeVisible();
    await renameTea();
    await expect
      .poll(notices)
      .toBe("已改名為「紅茶」。更新了 1 篇筆記的連結。更新了 3 個任務說明裡的連結。復原");
  });

  test("a folder renamed: a link by its path follows, in the one change with the linked folder", async () => {
    const { vault } = await open(
      tasksFileText([
        storedTask("整理", { folder: "札記", description: "[茶](札記/茶.md) [[茶]]" }),
      ]),
    );
    await expect.element(titleOf("整理")).toBeVisible();
    await userEvent.click(row("札記"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
    await userEvent.keyboard("筆記{Enter}");
    await expect
      .poll(() => changesOf(vault, "整理"))
      .toEqual([{ folder: "筆記", description: "[茶](筆記/茶.md) [[茶]]" }]);
  });

  test("no link in a description changes: the tasks file is not written, and nothing is said of tasks", async () => {
    const text = tasksFileText([storedTask("還書", { description: "[[別的]] `[[茶]]`" })]);
    const { vault } = await open(text);
    await expect.element(titleOf("還書")).toBeVisible();
    await renameTea();
    await expect.poll(notices).toBe("已改名為「紅茶」。復原");
    expect(vault.textOf(taskStorePath)).toBe(text);
  });

  test.each([
    ["cannot be read", '{ 壞了 "description":"看 [[茶]]"'],
    ["is of a newer Kushi", tasksFileText(tasks(), { version: 99 })],
  ])(
    "a tasks file that %s is left as it is, the note is renamed, and it is said",
    async (_, text) => {
      const { vault } = await open(text, { "a.md": "[[茶]]" });
      await renameTea();
      await expect.poll(() => vault.textOf(RED)).toBe("茶的內容\n");
      await expect
        .poll(notices)
        .toMatch(
          /^已改名為「紅茶」。更新了 1 篇筆記的連結。任務檔案不能修改，任務說明裡的連結沒有更新。/,
        );
      expect(vault.textOf(taskStorePath)).toBe(text);
      expect(vault.textOf("a.md")).toBe("[[紅茶]]");
    },
  );

  test("a description being written as the note moves keeps what is typed, with the link as it is now", async () => {
    const vault = vaultOf({ ...FILES, [taskStorePath]: tasksFileText(tasks()) });
    const { moveFile } = vault;
    const held = Promise.withResolvers<void>();
    const asked = vi.fn<() => void>();
    Object.assign(vault, {
      moveFile: async (from: NotePath, to: NotePath, version: { token: string }) => {
        asked();
        await held.promise;
        return moveFile(from, to, version);
      },
    });
    const { clock } = await openAppOn(vault);
    await expect.element(titleOf("還書")).toBeVisible();
    await renameTea();
    await expect.poll(() => asked.mock.calls).toHaveLength(1);
    await write("買茶", "，新寫的 [[[[茶]]");
    held.resolve();
    await expect.poll(() => description().element().textContent).toContain("新寫的 [[紅茶]]");
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("！");
    await leave();
    clock.advance(2_000);
    await expect
      .poll(() => descriptions(vault)[0])
      .toBe(`${REWRITTEN[0] ?? ""}，新寫的 [[紅茶]]！`);
  });
});

describe("on a Kushi server", () => {
  const open = async (stored = tasks(), files: Readonly<Record<string, string>> = {}) => {
    const app = await openWithPhone(
      { ...FILES, ...files, [taskStorePath]: tasksFileText(stored) },
      "/tasks",
      new Date(2026, 11, 23, 9),
    );
    await expect.poll(taskTitles).not.toEqual([]);
    const onServer = async () => storedIn((await app.onServer(taskStorePath))?.text).tasks;
    return {
      ...app,
      descriptions: async () => (await onServer()).map((task) => task.description),
      changeCounts: async () => (await onServer()).map(({ changes }) => changes.length),
    };
  };

  test("the server changes the descriptions as it moves, once, the app writes nothing, and it is said", async () => {
    const app = await open();
    await renameTea();
    await expect.poll(notices).toBe("已改名為「紅茶」。更新了 3 個任務說明裡的連結。復原");
    app.clock.advance(5_000);
    expect(await app.descriptions()).toEqual(REWRITTEN);
    expect(await app.changeCounts()).toEqual([2, 1, 2, 2, 1]);
    expect(app.writes).toEqual([]);
    // Written on from what the server made of it.
    await write("買茶", "二");
    await leave();
    app.clock.advance(2_000);
    await expect.poll(async () => (await app.descriptions())[0]).toBe(`${REWRITTEN[0]}二`);
  });

  /** Renames 茶, and writes in the description of 買茶 before the server has moved it. */
  const writeAsItMoves = async () => {
    const app = await open();
    const held = Promise.withResolvers<void>();
    app.beforeMove(() => held.promise);
    await renameTea();
    await expect.poll(app.movesAsked).toBe(1);
    await write("買茶", "二");
    const move = async () => {
      held.resolve();
      await expect.poll(async () => (await app.descriptions())[2]).toBe(REWRITTEN[2]);
      await expect.poll(notices).toContain("連結");
    };
    const saved = async () => {
      app.clock.advance(5_000);
      return (await app.descriptions())[0];
    };
    return { move, saved };
  };

  test("a description being written while the server moves: the words stay, the links follow", async () => {
    const { move, saved } = await writeAsItMoves();
    await move();
    await expect.poll(() => description().element().textContent).toContain("[[紅茶|那篇]]");
    await leave();
    await expect.poll(saved).toBe(`${REWRITTEN[0]}二`);
  });

  test("a description written while the server moves, and closed again: the words stay, the links follow", async () => {
    const { move, saved } = await writeAsItMoves();
    await leave();
    await move();
    await expect.poll(saved).toBe(`${REWRITTEN[0]}二`);
  });

  test("a description opened once the server moved the note, before the app is told: the links are changed once", async () => {
    // Changed once more, the new link would be taken for one to the other 葉.
    const app = await open([storedTask("掃地", { description: "[[根]]" })], {
      "根.md": "",
      "札記/葉.md": "",
    });
    const told = Promise.withResolvers<void>();
    app.beforeMoveIsTold(() => told.promise);
    await rename("根", "葉.md");
    await expect.poll(async () => (await app.descriptions())[0]).toBe("[[葉]]");
    comeBack();
    await frame();
    await write("掃地", "二");
    told.resolve();
    await expect.poll(notices).toContain("連結");
    await expect.poll(() => description().element().textContent).toBe("[[葉]]二");
    await leave();
    app.clock.advance(5_000);
    await expect.poll(async () => (await app.descriptions())[0]).toBe("[[葉]]二");
  });

  test("the note renamed on another device while a description is written here: the words stay, the links follow", async () => {
    const app = await open();
    await write("買茶", "二 [[[[茶]]");
    await app.renameThere(TEA, RED);
    await expect.poll(() => description().element().textContent).toContain("二 [[紅茶]]");
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("三");
    await leave();
    app.clock.advance(2_000);
    await expect
      .poll(async () => (await app.descriptions())[0])
      .toBe(`${REWRITTEN[0]}二 [[紅茶]]三`);
  });

  test("undone in the description being written once the note is renamed: what was typed goes, no link goes back", async () => {
    const app = await open();
    await write("買茶", "二 [[[[茶]]");
    await app.renameThere(TEA, RED);
    await expect.poll(() => description().element().textContent).toContain("二 [[紅茶]]");
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => description().element().textContent).not.toContain("二");
    await leave();
    app.clock.advance(2_000);
    await expect.poll(async () => (await app.descriptions())[0]).toBe(REWRITTEN[0]);
  });

  test("the note renamed on another device while what was written here waits to be saved", async () => {
    const app = await open();
    await write("買茶", "二");
    await leave();
    await app.renameThere(TEA, RED);
    // Saved, and saved again should the server's change have come after it.
    await expect
      .poll(async () => {
        app.clock.advance(2_000);
        return (await app.descriptions())[0];
      })
      .toBe(`${REWRITTEN[0]}二`);
  });

  test.runIf(inChromium)(
    "the note renamed on another device while a word is composed: it is not cut off, and the links follow",
    async () => {
      const app = await open();
      await write("買茶", "");
      await compose("ㄅㄚ");
      const composed = () => description().element().textContent ?? panic("no text");
      await app.renameThere(TEA, RED);
      await expect.poll(async () => (await app.descriptions())[0]).toBe(REWRITTEN[0]);
      expect(composed()).toContain("ㄅㄚ");
      await cdp().send("Input.insertText", { text: "八" });
      await expect.poll(composed).toContain("[[紅茶|那篇]]");
      await leave();
      app.clock.advance(2_000);
      await expect.poll(async () => (await app.descriptions())[0]).toBe(`${REWRITTEN[0]}八`);
    },
  );
});
