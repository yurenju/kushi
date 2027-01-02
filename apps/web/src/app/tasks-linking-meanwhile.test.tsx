// Linking a task to a folder (連結目錄) while something else goes on: other
// devices, the person going elsewhere, files that cannot be had. What the link
// then comes to, but for what is on screen: core's link-folder.test.ts.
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
/** A new folder, where and as it is offered. */
const makeNew = async () => {
  await userEvent.click(dialog().getByRole("option", { name: "建立新的目錄…" }));
  await userEvent.click(dialog().getByRole("button", { name: "建立並連結" }));
};
const folder = (name: string) =>
  dialog().getByRole("option", { name: new RegExp(`^${name}( |$)`) });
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
  await userEvent.click(button("更多"));
  await userEvent.click(page.getByRole("menuitem", { name: "連結目錄…" }));
  await makeNew();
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
    await makeNew();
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
});

describe("a folder two devices linked to two tasks", () => {
  const twice = () =>
    vaultWith(
      [
        storedTask("後連的", { folder: FOLDER }, "2026-12-21T01:00:00.000Z"),
        storedTask("先連的", { folder: FOLDER }, "2026-12-20T01:00:00.000Z"),
      ],
      { [`${FOLDER}/計畫.md`]: "計畫\n" },
    );

  test("can be chosen again by the task it belongs to, not by the other", async () => {
    await openAppOn(twice());
    for (const [name, disabled] of [
      ["先連的", "false"],
      ["後連的", "true"],
    ] as const) {
      await userEvent.click(title(name));
      await userEvent.click(button("重新選擇…"));
      await expect.element(folder(FOLDER)).toHaveAttribute("aria-disabled", disabled);
      await userEvent.keyboard("{Escape}");
      await expect.element(dialog()).not.toBeInTheDocument();
    }
  });
});

describe("a new main note in a folder already there, the settings", () => {
  const files = { "專案/菜園/計畫.md": "", "範本.md": "## 為什麼\n" };
  const slowSettings = (task: StoredTask) => {
    const vault = vaultWith([task], {
      ...files,
      [SETTINGS]: JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        taskFolders: { template: "範本.md" },
      }),
    });
    return { vault, ...holding(vault, "readNote", SETTINGS) };
  };

  test("not to be read: it is not made without its template, and says why; one with a main note can be linked", async () => {
    const vault = vaultWith([garden()], { ...files, [SETTINGS]: "{ 壞了" });
    await openAppOn(vault);
    await chooseLink();
    await expect.element(folder("專案/菜園")).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(folder("專案/菜園"), { force: true });
    await expect.element(dialog().getByText(/設定檔/)).toBeVisible();
    await userEvent.click(folder("專案/修理書桌"));
    await expect.poll(() => taskNow(vault).folder).toBe("專案/修理書桌");
  });

  test("still being read: the folder waits for them", async () => {
    const { vault, asked, letGo } = slowSettings(garden({ description: "" }));
    await openAppOn(vault);
    await chooseLink();
    await asked;
    await expect.element(folder("專案/菜園")).toHaveAttribute("aria-disabled", "true");
    letGo();
    await expect.element(folder("專案/菜園")).toHaveAttribute("aria-disabled", "false");
    await userEvent.click(folder("專案/菜園"));
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toBe("## 為什麼\n");
  });

  test("still being read: so does 建立 README.md", async () => {
    const { vault, asked, letGo } = slowSettings(garden({ folder: "專案/菜園", description: "" }));
    await openAppOn(vault);
    await userEvent.click(title("陽台種菜"));
    await asked;
    await expect.element(button("建立 README.md")).toBeDisabled();
    letGo();
    await userEvent.click(button("建立 README.md"));
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toBe("## 為什麼\n");
  });

  test("not to be read: 建立 README.md cannot be pressed, and says why", async () => {
    const task = garden({ folder: "專案/菜園", description: "" });
    await openAppOn(vaultWith([task], { ...files, [SETTINGS]: "{ 壞了" }));
    await userEvent.click(title("陽台種菜"));
    await expect.element(button("建立 README.md")).toBeDisabled();
    await expect.element(button("建立 README.md")).toHaveAccessibleDescription(/設定檔/);
  });
});
