// Linking a task to a folder (連結目錄) while something else goes on: other
// devices, the person going elsewhere, files that cannot be had.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import {
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { addressOf, showOnPhone, unmountApps } from "./testing.tsx";
import { editorText, moveTheMouse, notices, settings, SETTINGS } from "./today-testing.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const FOLDER = "專案/陽台種菜";
const README = `${FOLDER}/README.md`;
const garden = (values: Parameters<typeof storedTask>[1] = {}) =>
  storedTask("陽台種菜", { description: "想吃自己種的菜", ...values });
const vaultWith = (tasks: readonly StoredTask[], files: Readonly<Record<string, string>> = {}) =>
  vaultOf({
    "專案/修理書桌/README.md": "書桌\n",
    [taskStorePath]: tasksFileText(tasks),
    [SETTINGS]: JSON.stringify({
      version: 1,
      changedAt: "2026-12-20T09:00:00.000Z",
      taskFolders: { folder: "專案" },
    }),
    ...files,
  });
/** `task` with one more change. */
const changed = (task: StoredTask, set: object, at: string, more: object = {}): StoredTask => ({
  ...task,
  changes: [...task.changes, { id: `c-${at}`, at, set: { ...set }, ...more }],
});

const dialog = () => page.getByRole("dialog");
const button = (name: string) => page.getByRole("button", { name, exact: true });
const title = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
const chooseLink = async (name = "陽台種菜") => {
  const row = page.getByRole("listitem").filter({ hasText: name });
  await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
  await userEvent.click(page.getByRole("menuitem", { name: "連結目錄…" }));
  await expect.element(dialog()).toBeVisible();
};
const make = () => userEvent.click(dialog().getByRole("button", { name: "建立並連結" }));
const chooseExisting = async (folder: string) => {
  await userEvent.click(dialog().getByRole("button", { name: "選已有的目錄…" }));
  await expect.element(dialog().getByRole("combobox")).toHaveFocus();
  await userEvent.click(dialog().getByRole("option", { name: new RegExp(`^${folder}( |$)`) }));
};
const taskNow = (vault: MemoryVault, name = "陽台種菜") =>
  storedFile(vault).tasks.find((task) => task.title === name) ?? panic("no such task");
const comeBack = () => window.dispatchEvent(new Event("focus"));

/** Has `call` of `path` in the vault wait: resolves `asked` when it is made, goes on once `letGo` is called. */
const holding = (vault: MemoryVault, call: "createNote" | "readNote", path: string) => {
  const { promise: asked, resolve: ask } = Promise.withResolvers<void>();
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  const wait = async (at: string) => {
    if (at !== path) return;
    ask();
    await held;
  };
  const { createNote, readNote } = vault;
  Object.assign(
    vault,
    call === "createNote"
      ? {
          createNote: async (...args: Parameters<typeof createNote>) => {
            await wait(args[0]);
            return createNote(...args);
          },
        }
      : {
          readNote: async (at: Parameters<typeof readNote>[0]) => {
            await wait(at);
            return readNote(at);
          },
        },
  );
  return { asked, letGo };
};

describe("what is typed in one task, the tasks no longer to be changed", () => {
  const openTyped = async (vault: MemoryVault, path = "/tasks") => {
    const app = await openAppOn(vault, path);
    await userEvent.click(title("訂旅館"));
    await userEvent.click(page.getByRole("textbox", { name: "說明" }));
    await userEvent.keyboard("靠車站");
    vault.writeOutside(taskStorePath, tasksFileText(storedFile(vault).tasks, { version: 99 }));
    comeBack();
    await expect.element(page.getByText(/較新版本的 Kushi/)).toBeVisible();
    return app;
  };
  /** Where the app is once a page would have opened, and what is typed there. */
  const after = async (router: Parameters<typeof addressOf>[0]) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return [addressOf(router), page.getByRole("textbox", { name: "說明" }).query()?.textContent];
  };

  test("is not left for another's main note", async () => {
    const linked = garden({ folder: FOLDER, description: "" });
    const vault = vaultWith(
      [
        storedTask("訂旅館"),
        linked,
        storedTask("量長寬", { parent: linked.id, day: "2026-12-23" }),
      ],
      { [README]: "" },
    );
    const { router } = await openTyped(vault);
    await userEvent.click(title("陽台種菜"));
    expect(await after(router)).toEqual(["/tasks", "靠車站"]);
    await userEvent.click(button("屬於「陽台種菜」，打開"));
    expect(await after(router)).toEqual(["/tasks", "靠車站"]);
  });

  test("nor, on a daily note, for the task page", async () => {
    const parent = garden();
    const day = "2026-12-23";
    const vault = vaultWith(
      [storedTask("訂旅館", { day }), parent, storedTask("量長寬", { parent: parent.id, day })],
      { [`日記/${day}.md`]: "", [SETTINGS]: settings() },
    );
    const { router } = await openTyped(vault, `/n/日記/${day}.md`);
    await userEvent.click(button("屬於「陽台種菜」，打開"));
    expect(await after(router)).toEqual([`/n/日記/${day}.md`, "靠車站"]);
  });
});

test("on its page on a phone, its description cannot be typed in while it is linked: that would go with the page", async () => {
  await showOnPhone();
  const vault = vaultWith([garden()]);
  const { asked, letGo } = holding(vault, "createNote", README);
  const { router } = await openAppOn(vault, "/tasks");
  await userEvent.click(title("陽台種菜"));
  const text = page.getByRole("textbox", { name: "說明" });
  await expect.element(text).not.toHaveAttribute("aria-readonly", "true");
  await userEvent.click(button("這個任務的選單"));
  await userEvent.click(page.getByRole("menuitem", { name: "連結目錄…" }));
  await make();
  await asked;
  await expect.element(text).toHaveAttribute("aria-readonly", "true");
  await userEvent.click(text);
  await expect.element(page.getByText(/正在連結「陽台種菜」的目錄/)).toBeVisible();
  letGo();
  await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
  await expect.poll(() => vault.textOf(README)).toContain("想吃自己種的菜");
});

describe("a description written on another device", () => {
  test("before the link, which did not know it, is shown above the main note, and moved in", async () => {
    const made = garden();
    const wrote = changed(made, { description: "先買土" }, "2026-12-23T00:50:00.000Z");
    const link = { folder: FOLDER, description: "" };
    const task = changed(wrote, link, "2026-12-23T01:00:00.000Z", {
      movedDescription: made.changes[0]?.id,
    });
    const vault = vaultWith([task], { [README]: "想吃自己種的菜\n" });
    await openAppOn(vault, `/n/${README}`);
    await expect.element(page.getByText("先買土")).toBeVisible();
    await userEvent.click(button("搬進主筆記"));
    await expect.poll(() => vault.textOf(README)).toBe("想吃自己種的菜\n\n先買土\n");
    await expect.element(button("搬進主筆記")).not.toBeInTheDocument();
    await expect
      .poll(() => taskNow(vault).changes.at(-1))
      .toMatchObject({ set: { description: "" }, movedDescription: wrote.changes[1]?.id });
  });

  test("as it is linked, stays, the change that links it saying what was moved, if anything", async () => {
    const task = garden();
    const vault = vaultWith([task]);
    await openAppOn(vault);
    const { asked, letGo } = holding(vault, "createNote", README);
    await chooseLink();
    await make();
    await asked;
    const at = "2026-12-23T00:59:00.000Z";
    vault.writeOutside(
      taskStorePath,
      tasksFileText([changed(task, { description: "先買土" }, at)]),
    );
    letGo();
    await expect.poll(() => taskNow(vault).folder).toBe(FOLDER);
    expect(taskNow(vault).description).toBe("先買土");
    await expect.element(page.getByText("先買土")).toBeVisible();
  });

  test("moved in while Kushi is reading what changed, it shows in the open note", async () => {
    const vault = vaultWith([garden({ folder: FOLDER })], { [README]: "為什麼\n" });
    await openAppOn(vault, `/n/${README}`);
    await expect.poll(editorText).toContain("為什麼");
    await expect.element(button("搬進主筆記")).toBeVisible();
    // The note is read by then, the tasks are not.
    const { asked, letGo } = holding(vault, "readNote", taskStorePath);
    comeBack();
    await asked;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await userEvent.click(button("搬進主筆記"));
    await expect.poll(() => vault.textOf(README)).toContain("想吃自己種的菜");
    letGo();
    await expect.poll(editorText).toContain("想吃自己種的菜");
  });
});

describe("while a task is being linked", () => {
  const linking = async (path = "/tasks") => {
    const vault = vaultWith([garden({ day: "2026-12-23" }), storedTask("訂旅館")]);
    const { router } = await openAppOn(vault, path);
    const { asked, letGo } = holding(vault, "createNote", README);
    await chooseLink();
    await make();
    await asked;
    return { vault, router, letGo };
  };

  test("the person who went to write elsewhere stays there, told where the main note is", async () => {
    const { vault, router, letGo } = await linking();
    await router.navigate({ to: "/n/$", params: { _splat: "想法.md" } });
    await expect.poll(editorText).toContain("想法");
    await userEvent.click(
      page.elementLocator(document.querySelector(".kushi-editor-text") ?? panic("no text")),
    );
    await userEvent.keyboard("{End}寫");
    letGo();
    await expect.poll(() => taskNow(vault).folder).toBe(FOLDER);
    await userEvent.keyboard("到一半");
    expect(addressOf(router)).toBe("/n/想法.md");
    expect(editorText()).toContain("寫到一半");
    await moveTheMouse();
    await expect.poll(notices).toContain("「陽台種菜」連結了「專案/陽台種菜」。");
    await userEvent.click(button("打開主筆記"));
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
  });

  test("so does one who types something else on the page", async () => {
    const { vault, router, letGo } = await linking();
    await userEvent.click(title("訂旅館"));
    await userEvent.keyboard("，兩晚");
    letGo();
    await expect.poll(() => taskNow(vault).folder).toBe(FOLDER);
    await userEvent.keyboard("就好{Enter}");
    expect(addressOf(router)).toBe("/tasks");
    await expect.element(title("訂旅館，兩晚就好")).toBeVisible();
  });

  test("it is not opened to be edited, and says why: what was moved would be typed again", async () => {
    const { vault, router, letGo } = await linking();
    await userEvent.click(title("陽台種菜"));
    await expect.element(page.getByRole("textbox", { name: "說明" })).not.toBeInTheDocument();
    await expect.poll(notices).toContain("正在連結「陽台種菜」的目錄，連結好才能修改。");
    letGo();
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    expect(notices()).not.toContain("正在連結");
    expect(vault.textOf(README)).toBe("想吃自己種的菜\n");
    await expect.poll(() => taskNow(vault).description ?? "").toBe("");
  });

  test("another device having linked the folder to another task meanwhile, it is not linked", async () => {
    const { vault, letGo } = await linking();
    const [task, other] = [taskNow(vault), taskNow(vault, "訂旅館")];
    vault.writeOutside(
      taskStorePath,
      tasksFileText([task, changed(other, { folder: FOLDER }, "2026-12-23T00:59:00.000Z")]),
    );
    letGo();
    await expect.poll(notices).toContain("「訂旅館」已經連結這個目錄。");
    expect(taskNow(vault)).toMatchObject({ description: "想吃自己種的菜" });
    expect(taskNow(vault)).not.toHaveProperty("folder");
  });
});

describe("a new folder", () => {
  test.each([
    ["with a main note", README],
    ["with other files", `${FOLDER}/別的.md`],
  ])("that has appeared since, %s, is left alone: this one gets a number", async (_, path) => {
    const vault = vaultWith([garden()]);
    await openAppOn(vault);
    await chooseLink();
    vault.writeOutside(path, "別人的\n");
    await make();
    await expect.poll(() => taskNow(vault).folder).toBe(`${FOLDER} 2`);
    expect(vault.textOf(path)).toBe("別人的\n");
    expect(vault.textOf(`${FOLDER} 2/README.md`)).toBe("想吃自己種的菜\n");
  });

  test("this very link had made, the tasks not to be written then, is gone on with by 再試一次", async () => {
    const vault = vaultWith([garden({ description: "" })]);
    await openAppOn(vault);
    const { asked, letGo } = holding(vault, "createNote", README);
    await chooseLink();
    await make();
    await asked;
    const text = vault.textOf(taskStorePath) ?? "";
    vault.writeOutside(taskStorePath, "{ 壞了");
    letGo();
    await expect.poll(notices).toContain("沒有連結目錄");
    vault.writeOutside(taskStorePath, text);
    await userEvent.click(button("再試一次").last());
    await expect.poll(() => taskNow(vault).folder).toBe(FOLDER);
    expect(vault.textOf(`${FOLDER} 2/README.md`)).toBeUndefined();
  });
});

describe("a folder two devices linked to two tasks", () => {
  const twice = (files: Readonly<Record<string, string>> = {}) =>
    vaultWith(
      [
        storedTask("後連的", { folder: FOLDER }, "2026-12-21T01:00:00.000Z"),
        storedTask("先連的", { folder: FOLDER }, "2026-12-20T01:00:00.000Z"),
      ],
      { [`${FOLDER}/計畫.md`]: "計畫\n", ...files },
    );

  test("gets its main note back from the task it belongs to", async () => {
    const vault = twice();
    await openAppOn(vault);
    await userEvent.click(title("先連的"));
    await userEvent.click(button("建立或挑一篇…"));
    await userEvent.click(dialog().getByRole("option", { name: /^計畫/ }));
    await expect.poll(() => vault.textOf(README)).toBe("計畫\n");
    expect(notices()).not.toContain("沒有連結目錄");
  });

  test("can be chosen again by the task it belongs to, not by the other", async () => {
    await openAppOn(twice());
    for (const [name, disabled] of [
      ["先連的", "false"],
      ["後連的", "true"],
    ] as const) {
      await userEvent.click(title(name));
      await userEvent.click(button("重新選擇…"));
      await userEvent.click(dialog().getByRole("button", { name: "選已有的目錄…" }));
      await expect
        .element(dialog().getByRole("option", { name: new RegExp(`^${FOLDER} `) }))
        .toHaveAttribute("aria-disabled", disabled);
      // To the first dialog, and out of it.
      await userEvent.keyboard("{Escape}");
      await expect.element(dialog().getByRole("textbox")).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(dialog()).not.toBeInTheDocument();
    }
  });
});

test("a note is not renamed to be the main note of a folder that another task has by now", async () => {
  const task = garden();
  const other = storedTask("訂旅館");
  const vault = vaultWith([task, other], { [`${FOLDER}/計畫.md`]: "計畫\n" });
  await openAppOn(vault);
  await chooseLink();
  await chooseExisting(FOLDER);
  vault.writeOutside(
    taskStorePath,
    tasksFileText([task, changed(other, { folder: FOLDER }, "2026-12-23T00:59:00.000Z")]),
  );
  await userEvent.click(dialog().getByRole("option", { name: /^計畫/ }));
  await expect.poll(notices).toContain("「訂旅館」已經連結這個目錄。");
  expect(vault.textOf(`${FOLDER}/計畫.md`)).toBe("計畫\n");
  expect(vault.textOf(README)).toBeUndefined();
});

test("a deletion undone, a folder linked to another task since is that one's; one linked to both before is not lost", async () => {
  const linked = garden({ folder: FOLDER, description: "" });
  const other = storedTask("訂旅館");
  const shared = "專案/修理書桌";
  const first = storedTask("先連的", { folder: shared }, "2026-12-19T01:00:00.000Z");
  const second = storedTask("後連的", { folder: shared }, "2026-12-20T01:00:00.000Z");
  const vault = vaultWith([linked, other, first, second], { [README]: "" });
  const { clock } = await openAppOn(vault);
  const deleteAndUndo = async (name: string, meanwhile: () => void) => {
    await userEvent.click(
      page
        .getByRole("listitem")
        .filter({ hasText: name })
        .getByRole("button", { name: "這個任務的選單" }),
    );
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    await expect.poll(notices).toContain(`已刪除「${name}」`);
    clock.advance(2_000);
    await expect.poll(() => taskNow(vault, name)).toMatchObject({ deleted: true });
    meanwhile();
    comeBack();
    await userEvent.click(button("復原"));
    clock.advance(2_000);
    await expect.poll(() => taskNow(vault, name)).not.toHaveProperty("deleted");
  };
  await deleteAndUndo("陽台種菜", () => {
    const { tasks } = storedFile(vault);
    const now = tasks.map((task) =>
      task.id === other.id ? changed(task, { folder: FOLDER }, "2026-12-23T00:59:00.000Z") : task,
    );
    vault.writeOutside(taskStorePath, tasksFileText(now));
  });
  expect(taskNow(vault)).not.toHaveProperty("folder");
  expect(taskNow(vault, "訂旅館").folder).toBe(FOLDER);
  await expect
    .poll(notices)
    .toContain("「陽台種菜」復原了，但「專案/陽台種菜」已經連結「訂旅館」，所以沒有連結目錄。");
  await deleteAndUndo("先連的", () => {});
  expect(taskNow(vault, "先連的").folder).toBe(shared);
});

describe("a new main note in a folder already there, the settings", () => {
  const newOne = () => dialog().getByRole("option", { name: "建立新的 README.md" });

  test("not to be read: it is not made without its template, and says why", async () => {
    const vault = vaultWith([garden()], { "專案/菜園/計畫.md": "", [SETTINGS]: "{ 壞了" });
    await openAppOn(vault);
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.element(newOne()).toHaveAttribute("aria-disabled", "true");
    await expect.element(dialog().getByText(/設定檔/)).toBeVisible();
  });

  test("still being read: it waits for them", async () => {
    const vault = vaultWith([garden({ folder: "專案/菜園", description: "" })], {
      "專案/菜園/計畫.md": "",
      "範本.md": "## 為什麼\n",
      [SETTINGS]: JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        taskFolders: { template: "範本.md" },
      }),
    });
    const { asked, letGo } = holding(vault, "readNote", SETTINGS);
    await openAppOn(vault);
    await userEvent.click(title("陽台種菜"));
    await userEvent.click(button("建立或挑一篇…"));
    await asked;
    await expect.element(newOne()).toHaveAttribute("aria-disabled", "true");
    letGo();
    await expect.element(newOne()).toHaveAttribute("aria-disabled", "false");
    await userEvent.click(newOne());
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toBe("## 為什麼\n");
  });
});
