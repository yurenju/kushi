// Folders tasks are linked to (連結目錄) renamed and moved in Kushi: the tasks
// follow, changed once by whoever makes the move, this app or the server.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { type NotePath, VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedIn,
  storedTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { addressOf, showFileTreeIn, textsOf, unmountApps } from "./testing.tsx";
import { notices } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => {
  showFileTreeIn("筆記庫");
  showFileTreeIn("日記本");
});
afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const GARDEN = "專案/陽台種菜";
const README = `${GARDEN}/README.md`;
const garden = (values: Parameters<typeof storedTask>[1] = {}) =>
  storedTask("把陽台變成菜園", { folder: GARDEN, ...values });
const filesWith = (tasks: string, files: Readonly<Record<string, string>> = {}) => ({
  [README]: "為什麼要種菜\n",
  "專案/a.md": "",
  "封存/a.md": "",
  [taskStorePath]: tasks,
  ...files,
});

const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const main = () => page.getByRole("main");
const heading = (name = "把陽台變成菜園") => page.getByRole("heading", { name, level: 1 });
const rename = async (name: string, to: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
  await userEvent.keyboard(`${to}{Enter}`);
};
const moveTo = async (name: string, folder: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "搬移到…" }));
  await expect.element(page.getByRole("dialog").getByRole("combobox")).toHaveFocus();
  await userEvent.keyboard(`${folder}{Enter}`);
};
/** A move is over: the notice says how the links went. */
const moved = () => expect.poll(notices).toMatch(/連結/);

describe("in local mode", () => {
  const open = async (tasks: string, files?: Readonly<Record<string, string>>, path = "/tasks") =>
    openAppOn(vaultOf(filesWith(tasks, files)), path);
  const foldersIn = (vault: MemoryVault) => storedFile(vault).tasks.map(({ folder }) => folder);

  test("the folder renamed with its main note open: the page is the task's still, and the task is changed once", async () => {
    const { vault, clock, router } = await open(tasksFileText([garden()]), {}, `/n/${README}`);
    await expect.element(heading()).toBeVisible();
    await rename("陽台種菜", "種菜");
    await expect.poll(() => addressOf(router)).toBe("/n/專案/種菜/README.md");
    await expect.element(heading()).toBeVisible();
    await expect.poll(() => changesOf(vault, "把陽台變成菜園")).toEqual([{ folder: "專案/種菜" }]);
    clock.advance(5_000);
    expect(changesOf(vault, "把陽台變成菜園")).toHaveLength(1);
    expect(vault.textOf("專案/種菜/README.md")).toBe("為什麼要種菜\n");
  });

  test("the folder above moved: subtasks and deleted tasks linked inside follow, one whose name begins the same does not", async () => {
    const task = garden();
    const { vault } = await open(
      tasksFileText([
        task,
        storedTask("育苗", { parent: task.id, folder: `${GARDEN}/育苗` }),
        storedTask("刪掉的", { folder: "專案/舊的", deleted: true }),
        storedTask("別的", { folder: "專案2" }),
      ]),
      { "專案2/README.md": "" },
    );
    const writes = vi.spyOn(vault, "writeNote");
    await moveTo("專案", "封存");
    await expect
      .poll(() => foldersIn(vault))
      .toEqual([`封存/${GARDEN}`, `封存/${GARDEN}/育苗`, "封存/專案/舊的", "專案2"]);
    expect(writes.mock.calls.filter(([path]) => path === taskStorePath)).toHaveLength(1);
    await userEvent.click(main().getByText("把陽台變成菜園"));
    await expect.element(heading()).toBeVisible();
  });

  test("changed in case alone", async () => {
    const task = storedTask("練琴", { folder: "piano" });
    const { vault } = await open(tasksFileText([task]), { "piano/README.md": "" });
    await rename("piano", "Piano");
    await expect.poll(() => foldersIn(vault)).toEqual(["Piano"]);
  });

  test("a file moved, the main note itself too, changes no task", async () => {
    const text = tasksFileText([garden()]);
    const { vault } = await open(text, {}, `/n/${README}`);
    await expect.element(row("README")).toBeVisible();
    await rename("README", "說明");
    await expect.poll(() => vault.textOf(`${GARDEN}/說明.md`)).toBeDefined();
    await moved();
    expect(vault.textOf(taskStorePath)).toBe(text);
  });

  test("a change not written yet when the folder moves is written with it", async () => {
    const { vault, clock } = await open(tasksFileText([garden()]));
    await userEvent.click(page.getByRole("textbox", { name: "新增任務" }));
    await userEvent.keyboard("買土{Enter}");
    await rename("專案", "計畫");
    await expect
      .poll(() => storedFile(vault).tasks.map(({ title, folder }) => [title, folder]))
      .toEqual([
        ["把陽台變成菜園", "計畫/陽台種菜"],
        ["買土", undefined],
      ]);
    clock.advance(5_000);
    expect(notices()).not.toContain("任務");
  });

  test("a task another program linked since the file was read follows too", async () => {
    const task = garden();
    const { vault } = await open(tasksFileText([task]));
    await expect.element(main().getByText("把陽台變成菜園")).toBeVisible();
    const other = storedTask("搬家", { folder: "專案/搬家" });
    vault.writeOutside(taskStorePath, tasksFileText([task, other]));
    await rename("專案", "計畫");
    await expect.poll(() => foldersIn(vault)).toEqual(["計畫/陽台種菜", "計畫/搬家"]);
  });

  test("renamed to where another task's was before it went in another program: it is not that one's, and all of its own follow", async () => {
    const old = storedTask("以前的", { folder: "專案/花園" });
    const task = garden();
    const { vault } = await open(tasksFileText([old, task]));
    await expect.element(main().getByText("把陽台變成菜園")).toBeVisible();
    const other = storedTask("別處連的", { folder: GARDEN });
    vault.writeOutside(taskStorePath, tasksFileText([old, task, other]));
    await userEvent.click(row("專案"));
    await rename("陽台種菜", "花園");
    await expect.poll(() => foldersIn(vault)).toEqual([undefined, "專案/花園", "專案/花園"]);
    expect(changesOf(vault, "以前的")).toEqual([{ folder: null }]);
  });

  test("a move that fails changes no task", async () => {
    const text = tasksFileText([garden()]);
    const { vault } = await open(text);
    vault.failWrites(true);
    await rename("專案", "計畫");
    await expect.poll(notices).toContain("沒有改名");
    vault.failWrites(false);
    expect(vault.textOf(taskStorePath)).toBe(text);
    expect(notices()).not.toContain("任務");
  });

  test("moved in part, the tasks of the folders moved whole follow, the others stay", async () => {
    const vault = vaultOf({
      "專案/先/README.md": "",
      "專案/後/README.md": "",
      "專案/後/深/a.md": "",
      [taskStorePath]: tasksFileText([
        storedTask("先的", { folder: "專案/先" }),
        storedTask("後的", { folder: "專案/後" }),
        storedTask("上面的", { folder: "專案" }),
      ]),
    });
    const { moveFile } = vault;
    Object.assign(vault, {
      moveFile: async (from: NotePath, ...rest: [NotePath, { token: string }]) =>
        from.startsWith("專案/後/")
          ? err(new VaultAccessFailed("no access"))
          : moveFile(from, ...rest),
    });
    await openAppOn(vault);
    await rename("專案", "計畫");
    await expect.poll(notices).toContain("只搬了一部分");
    await expect.poll(() => foldersIn(vault)).toEqual(["計畫/先", "專案/後", "專案"]);
  });

  test.each([
    ["cannot be read", '{ 壞了 "folder":"專案/陽台種菜"'],
    ["is of a newer Kushi", tasksFileText([garden()], { version: 99 })],
  ])("a tasks file that %s is left as it is, and the folder moves", async (_, text) => {
    const { vault } = await open(text);
    await rename("專案", "計畫");
    await expect.poll(() => vault.textOf("計畫/陽台種菜/README.md")).toBeDefined();
    await moved();
    expect(vault.textOf(taskStorePath)).toBe(text);
    expect(textsOf(".notice").join()).not.toContain("任務");
  });
});

describe("on a Kushi server", () => {
  const open = async (path = "/tasks") => {
    const app = await openWithPhone(
      filesWith(tasksFileText([garden()])),
      path,
      new Date(2026, 11, 23, 9),
    );
    const changes = async () =>
      storedIn((await app.onServer(taskStorePath))?.text).tasks.map((task) =>
        task.changes.slice(1).map(({ set }) => set),
      );
    const copies = async () => (await app.filesOnServer()).filter((file) => /衝突/.test(file));
    return { ...app, changes, copies };
  };
  const seen = () => expect.element(main().getByText("把陽台變成菜園")).toBeVisible();

  test("the server changes the task as it moves, once, and the app writes nothing", async () => {
    const app = await open(`/n/${README}`);
    await expect.element(heading()).toBeVisible();
    await rename("陽台種菜", "種菜");
    await expect.poll(() => addressOf(app.router)).toBe("/n/專案/種菜/README.md");
    await expect.element(heading()).toBeVisible();
    app.clock.advance(5_000);
    expect(await app.changes()).toEqual([[{ folder: "專案/種菜" }]]);
    expect(app.writes).toEqual([]);
    // What is changed next goes on from the server's change.
    await userEvent.click(main().getByRole("checkbox", { name: "把陽台變成菜園" }));
    app.clock.advance(2_000);
    await expect.poll(app.changes).toEqual([[{ folder: "專案/種菜" }, { status: "done" }]]);
    expect(await app.copies()).toEqual([]);
  });

  test.each(["online", "offline"] as const)(
    "another device moves the folder while a change waits here, %s: both are kept, with no conflict copy",
    async (how) => {
      const app = await open();
      await seen();
      if (how === "offline") app.goOffline();
      await userEvent.click(main().getByRole("checkbox", { name: "把陽台變成菜園" }));
      if (how === "offline") app.clock.advance(1_000);
      await expect.poll(() => app.vault.remote.pending()).toBe(how === "offline" ? 1 : 0);
      await app.renameThere(notePath("專案"), notePath("計畫"));
      if (how === "offline") app.comeBack();
      else app.clock.advance(1_000);
      await expect
        .poll(async () => (await app.changes())[0]?.toSorted((a) => ("folder" in a ? -1 : 1)))
        .toEqual([{ folder: "計畫/陽台種菜" }, { status: "done" }]);
      expect(await app.copies()).toEqual([]);
    },
  );

  test("the folder moved by another device is found from the task here", async () => {
    const app = await open();
    await seen();
    await app.renameThere(notePath("專案"), notePath("計畫"));
    await expect.element(row("計畫")).toBeVisible();
    await expect
      .poll(() => app.reads.filter((path) => path === taskStorePath).length)
      .toBeGreaterThan(1);
    await userEvent.click(main().getByText("把陽台變成菜園"));
    await expect.poll(() => addressOf(app.router)).toBe("/n/計畫/陽台種菜/README.md");
    expect(app.writes).toEqual([]);
  });

  test("a task changed while the server moves keeps the change", async () => {
    const app = await open();
    await seen();
    await rename("專案", "計畫");
    await userEvent.click(main().getByRole("checkbox", { name: "把陽台變成菜園" }));
    app.clock.advance(2_000);
    await expect
      .poll(async () => (await app.changes())[0])
      .toEqual([{ folder: "計畫/陽台種菜" }, { status: "done" }]);
    expect(await app.copies()).toEqual([]);
  });
});
