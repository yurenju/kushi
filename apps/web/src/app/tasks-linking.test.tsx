// Linking a task to a folder (連結目錄): its description moves to the folder's
// main note (主筆記), whatever fails on the way.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { addressOf, textsOf, unmountApps, untilShown } from "./testing.tsx";
import { editorText, notices, SETTINGS } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";
import { frame } from "./typing-testing.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const README = "專案/陽台種菜/README.md";
const DESCRIPTION = "想吃到自己種的菜。\n先看 [日照](./資料/日照.md)。";
const settings = (taskFolders: Readonly<Record<string, string>>) =>
  JSON.stringify({ version: 1, changedAt: "2026-12-20T09:00:00.000Z", taskFolders });
const garden = (values: Parameters<typeof storedTask>[1] = {}) =>
  storedTask("陽台種菜", { description: DESCRIPTION, ...values });
const vaultWith = (
  files: Readonly<Record<string, string>> = {},
  tasks = [garden()],
  taskFolders: Readonly<Record<string, string>> = { folder: "專案" },
) =>
  vaultOf({
    "專案/修理書桌/README.md": "書桌\n",
    "資料/日照.md": "",
    [taskStorePath]: tasksFileText(tasks),
    [SETTINGS]: settings(taskFolders),
    ...files,
  });

const dialog = () => page.getByRole("dialog");
const nameBox = () => dialog().getByRole("textbox", { name: "目錄的名稱" });
const button = (name: string) => page.getByRole("button", { name, exact: true });
/** 連結目錄… in the ⋯ of the task `title`. */
const chooseLink = async (title = "陽台種菜") => {
  const row = page.getByRole("listitem").filter({ hasText: title });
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
const taskNow = (vault: MemoryVault) => storedFile(vault).tasks[0];
/** Has the vault's `call` fail for the main note as long as what it returns is not called. */
const failing = (vault: MemoryVault, call: "createNote" | "writeNote", path = README) => {
  let isFailing = true;
  const real = vault[call].bind(vault);
  Object.assign(vault, {
    [call]: async (...args: Parameters<MemoryVault["writeNote"]>) =>
      isFailing && args[0] === path ? err(new VaultAccessFailed("not now")) : real(...args),
  });
  return () => {
    isFailing = false;
  };
};

describe("a new folder", () => {
  test("is called as the task, has the description in its main note, and opens there to be written in", async () => {
    const { vault, router } = await openAppOn(vaultWith());
    await chooseLink();
    await expect.element(nameBox()).toHaveValue("陽台種菜");
    await make();
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    // From its folder the link points to the same note.
    expect(vault.textOf(README)).toBe("想吃到自己種的菜。\n先看 [日照](../../資料/日照.md)。\n");
    await expect
      .poll(() => changesOf(vault, "陽台種菜"))
      .toEqual([{ folder: "專案/陽台種菜", description: "" }]);
    await expect.element(page.getByRole("heading", { name: "陽台種菜", level: 1 })).toBeVisible();
    await expect.poll(() => document.activeElement?.className).toContain("kushi-editor-text");
  });

  test("starts from the template, the description after it, a blank line between", async () => {
    const vault = vaultWith({ "範本/專案.md": "## 為什麼\n\n開始於 {{date}}\n" }, [garden()], {
      folder: "專案",
      template: "範本/專案.md",
    });
    await openAppOn(vault);
    await chooseLink();
    await make();
    await expect
      .poll(() => vault.textOf(README))
      .toMatch(/^## 為什麼\n\n開始於 2026-12-23\n\n想吃到自己種的菜。/);
  });

  test("can be called something else; a name taken gets a number, or is said to be", async () => {
    const vault = vaultWith({ "專案/陽台種菜/筆記.md": "" });
    await openAppOn(vault);
    await chooseLink();
    await expect.element(nameBox()).toHaveValue("陽台種菜 2");
    await userEvent.fill(nameBox(), "修理書桌");
    await expect.element(nameBox()).toHaveAccessibleDescription("這個目錄裡已經有「修理書桌」。");
    await expect.element(dialog().getByRole("button", { name: "建立並連結" })).toBeDisabled();
    await userEvent.fill(nameBox(), "菜園");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toContain("自己種的菜");
  });

  test("with nowhere chosen to put it, that is asked first, and kept", async () => {
    const vault = vaultWith({}, [garden()], {});
    await openAppOn(vault);
    await chooseLink();
    await expect.element(dialog().getByRole("button", { name: "建立並連結" })).toBeDisabled();
    await userEvent.click(dialog().getByRole("button", { name: /^放在哪裡 還沒選/ }));
    await expect.element(dialog().getByRole("combobox")).toHaveFocus();
    await userEvent.click(dialog().getByRole("option", { name: "專案", exact: true }));
    await expect.element(dialog().getByRole("button", { name: /^放在哪裡 專案/ })).toBeVisible();
    await make();
    await expect.poll(() => vault.textOf(README)).toContain("自己種的菜");
    expect(vault.textOf(SETTINGS)).toContain('"folder": "專案"');
  });

  test("goes to the vault's top level when that is chosen, in a vault with no folder too", async () => {
    const vault = vaultOf({
      [taskStorePath]: tasksFileText([garden({ description: "想吃自己種的菜" })]),
    });
    await openAppOn(vault);
    await chooseLink();
    await userEvent.click(dialog().getByRole("button", { name: /^放在哪裡 還沒選/ }));
    await userEvent.click(dialog().getByRole("option", { name: "/ 筆記庫最上層" }));
    await expect
      .element(dialog().getByRole("button", { name: /^放在哪裡 筆記庫最上層/ }))
      .toBeVisible();
    await make();
    await expect.poll(() => vault.textOf("陽台種菜/README.md")).toBe("想吃自己種的菜\n");
    await expect.poll(() => taskNow(vault)?.folder).toBe("陽台種菜");
  });

  test("not made, nothing is linked and the description stays; tried again, it is there once", async () => {
    const vault = vaultWith();
    const works = failing(vault, "createNote");
    await openAppOn(vault);
    await chooseLink();
    await make();
    await expect.poll(notices).toContain("「陽台種菜」沒有連結目錄，說明還在任務裡。");
    expect(taskNow(vault)).toMatchObject({ description: DESCRIPTION });
    expect(taskNow(vault)).not.toHaveProperty("folder");
    works();
    await userEvent.click(button("再試一次"));
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/陽台種菜");
    expect(vault.textOf(README)?.match(/自己種的菜/g)).toHaveLength(1);
  });

  test.each([[""], ["，順便種香草"]])(
    "made, but the tasks broken meanwhile: nothing is lost, and 再試一次 puts there the description it has then, once (with %j added)",
    async (added) => {
      const vault = vaultWith();
      const { createNote } = vault;
      const text = vault.textOf(taskStorePath) ?? "";
      let isFirst = true;
      Object.assign(vault, {
        createNote: async (...args: Parameters<typeof createNote>) => {
          const made = await createNote(...args);
          if (isFirst) {
            isFirst = false;
            vault.writeOutside(taskStorePath, "{ 壞了");
            window.dispatchEvent(new Event("focus"));
            await untilShown(() => document.body.textContent.includes("任務檔案"));
          }
          return made;
        },
      });
      await openAppOn(vault);
      await chooseLink();
      await make();
      await expect.poll(notices).toContain("沒有連結目錄");
      vault.writeOutside(
        taskStorePath,
        text.replaceAll("想吃到自己種的菜。", `想吃到自己種的菜。${added}`),
      );
      await userEvent.click(button("再試一次").last());
      await expect.poll(() => taskNow(vault)?.folder).toBe("專案/陽台種菜");
      expect(vault.textOf(README)?.match(/自己種的菜/g)).toHaveLength(1);
      expect(vault.textOf(README)).toContain(`想吃到自己種的菜。${added}\n`);
    },
  );
});

describe("a folder already there", () => {
  test("with a main note, in whatever case, gets the description at its end", async () => {
    const vault = vaultWith({ "專案/菜園/Readme.md": "原本的內容\n" });
    const { router } = await openAppOn(vault);
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.poll(() => addressOf(router)).toBe("/n/專案/菜園/Readme.md");
    expect(vault.textOf("專案/菜園/Readme.md")).toMatch(/^原本的內容\n\n想吃到自己種的菜。\n/);
    await expect.poll(() => taskNow(vault)).toMatchObject({ folder: "專案/菜園" });
  });

  test("whose main note is open: what is typed there is kept, and the text shows", async () => {
    const vault = vaultWith({ "專案/菜園/README.md": "原本的內容\n" }, [
      garden({ day: "2026-12-23" }),
    ]);
    const { router } = await openAppOn(vault, "/n/專案/菜園/README.md");
    await expect.poll(editorText).toContain("原本的內容");
    await userEvent.click(page.getByRole("main").getByText("原本的內容"));
    await userEvent.keyboard("{Home}剛打的");
    await router.navigate({ to: "/tasks" });
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.poll(editorText).toMatch(/剛打的原本的內容.*自己種的菜/s);
    expect(vault.textOf("專案/菜園/README.md")).toMatch(/^剛打的原本的內容\n\n想吃到/);
  });

  test("with none, one of its notes is renamed to be it, the links to that following", async () => {
    const vault = vaultWith({
      "專案/菜園/計畫.md": "計畫內容\n",
      "專案/菜園/深處/a.md": "",
      "連過去.md": "[計畫](專案/菜園/計畫.md)\n",
    });
    await openAppOn(vault);
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.element(dialog().getByText("「菜園」裡還沒有 README.md")).toBeVisible();
    expect(textsOf("dialog[open] [role=option]")).toEqual([
      "建立新的 README.md",
      "計畫改名成 README.md",
    ]);
    await userEvent.click(dialog().getByRole("option", { name: /^計畫/ }));
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/菜園");
    expect(vault.textOf("專案/菜園/README.md")).toMatch(/^計畫內容\n\n想吃到/);
    expect(vault.textOf("專案/菜園/計畫.md")).toBeUndefined();
    expect(vault.textOf("連過去.md")).toBe("[計畫](專案/菜園/README.md)\n");
  });

  test("with none, or a new one is made in it", async () => {
    const vault = vaultWith({ "專案/菜園/計畫.md": "計畫內容\n" });
    await openAppOn(vault);
    await chooseLink();
    await chooseExisting("專案/菜園");
    await userEvent.click(dialog().getByRole("option", { name: "建立新的 README.md" }));
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toContain("自己種的菜");
    expect(vault.textOf("專案/菜園/計畫.md")).toBe("計畫內容\n");
  });

  test("of another task cannot be chosen, and says whose it is", async () => {
    const vault = vaultWith({}, [garden(), storedTask("修理書桌", { folder: "專案/修理書桌" })]);
    await openAppOn(vault);
    await chooseLink();
    await userEvent.click(dialog().getByRole("button", { name: "選已有的目錄…" }));
    const option = dialog().getByRole("option", { name: /^專案\/修理書桌/ });
    await expect.element(option).toHaveAttribute("aria-disabled", "true");
    await userEvent.fill(dialog().getByRole("combobox"), "修理");
    await expect.element(dialog().getByText("「修理書桌」已經連結這個目錄。")).toBeVisible();
  });

  test("whose main note cannot be written: nothing is linked and the description stays", async () => {
    const path = "專案/菜園/README.md";
    const vault = vaultWith({ [path]: "原本的內容\n" });
    failing(vault, "writeNote", path);
    await openAppOn(vault);
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.poll(notices).toContain("沒有連結目錄");
    expect(vault.textOf(path)).toBe("原本的內容\n");
    expect(taskNow(vault)).toMatchObject({ description: DESCRIPTION });
    expect(taskNow(vault)).not.toHaveProperty("folder");
  });

  test("offline on a server's vault, a note of it cannot be renamed, and says why; a new one can be made", async () => {
    const { goOffline, vault } = await openWithPhone(
      {
        "專案/菜園/計畫.md": "計畫內容\n",
        [taskStorePath]: tasksFileText([garden()]),
        [SETTINGS]: settings({ folder: "專案" }),
      },
      "/tasks",
      new Date(2026, 11, 23, 9),
    );
    await expect.element(page.getByRole("button", { name: /^陽台種菜/ })).toBeVisible();
    goOffline();
    await chooseLink();
    await chooseExisting("專案/菜園");
    await userEvent.fill(dialog().getByRole("combobox"), "計畫");
    await expect.element(dialog().getByRole("option")).toHaveAttribute("aria-disabled", "true");
    await expect.element(dialog().getByText(/離線/)).toBeVisible();
    await userEvent.fill(dialog().getByRole("combobox"), "");
    await userEvent.click(dialog().getByRole("option", { name: "建立新的 README.md" }));
    await expect
      .poll(async () => (await vault.readNote(notePath("專案/菜園/README.md")))._tag)
      .toBe("Ok");
  });
});

describe("in the task's row", () => {
  test("連結目錄… takes along what is half typed as the description", async () => {
    const { vault } = await openAppOn(vaultWith({}, [garden({ description: "" })]));
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await userEvent.click(page.getByRole("textbox", { name: "說明" }));
    await userEvent.keyboard("剛打的說明");
    await userEvent.click(button("連結目錄…"));
    await make();
    await expect.poll(() => vault.textOf(README)).toBe("剛打的說明\n");
    await expect.poll(() => taskNow(vault)).toMatchObject({ folder: "專案/陽台種菜" });
    expect(taskNow(vault)?.description ?? "").toBe("");
  });

  test("a linked task says so, and its title opens the main note; one under it says where it belongs and goes there", async () => {
    const parent = garden({ folder: "專案/陽台種菜", description: "" });
    const vault = vaultWith({ [README]: "內文\n" }, [
      parent,
      storedTask("量長寬", { parent: parent.id, day: "2026-12-23" }),
    ]);
    const { router } = await openAppOn(vault);
    await userEvent.click(page.getByRole("button", { name: "陽台種菜，有連結目錄，打開主筆記" }));
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    await router.navigate({ to: "/tasks" });
    await userEvent.click(page.getByRole("button", { name: "屬於「陽台種菜」，打開" }));
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
  });

  test("取消連結目錄 leaves every file and the subtasks; 復原 links it again", async () => {
    const parent = garden({ folder: "專案/陽台種菜", description: "" });
    const vault = vaultWith({ [README]: "內文\n" }, [
      parent,
      storedTask("量長寬", { parent: parent.id }),
    ]);
    const { clock } = await openAppOn(vault);
    const row = page.getByRole("listitem").filter({ hasText: "有連結目錄" });
    await expect.element(page.getByRole("button", { name: /有連結目錄/ })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }).last());
    await userEvent.click(page.getByRole("menuitem", { name: "取消連結目錄" }));
    await expect.poll(() => changesOf(vault, "陽台種菜")).toEqual([{ folder: null }]);
    expect(vault.textOf(README)).toBe("內文\n");
    expect(storedFile(vault).tasks[1]?.parent).toBe(parent.id);
    await expect.element(row).not.toBeInTheDocument();
    await userEvent.click(button("復原"));
    clock.advance(2_000);
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/陽台種菜");
  });

  test.each([
    [
      "another task's by then",
      (vault: MemoryVault) =>
        vault.writeOutside(
          taskStorePath,
          tasksFileText([
            ...storedFile(vault).tasks,
            storedTask("香草", { folder: "專案/陽台種菜" }),
          ]),
        ),
      "它已經連結「香草」。",
    ],
    [
      "gone by then",
      (vault: MemoryVault) => vault.deleteOutside(README),
      "找不到這個目錄，可能被搬走或刪掉了。",
    ],
  ])("復原 of that with the folder %s says why it is not linked", async (_, change, why) => {
    const vault = vaultWith({ [README]: "內文\n" }, [
      garden({ folder: "專案/陽台種菜", description: "" }),
    ]);
    await openAppOn(vault);
    await expect.element(page.getByRole("button", { name: /有連結目錄/ })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }).last());
    await userEvent.click(page.getByRole("menuitem", { name: "取消連結目錄" }));
    await expect.poll(() => changesOf(vault, "陽台種菜")).toEqual([{ folder: null }]);
    const lists = vi.spyOn(vault, "listTree");
    const reads = vi.spyOn(vault, "readNote");
    change(vault);
    window.dispatchEvent(new Event("focus"));
    for (const calls of [lists, reads]) {
      await expect
        .poll(() => calls.mock.settledResults.map(({ type }) => type))
        .toContain("fulfilled");
    }
    await frame();
    await userEvent.click(button("復原"));
    await expect.poll(notices).toContain(`「陽台種菜」沒有重新連結「專案/陽台種菜」：${why}`);
    expect(notices()).not.toContain("不再連結");
    expect(changesOf(vault, "陽台種菜")).toEqual([{ folder: null }]);
  });

  test("the folder gone: it opens in place, says so, and can be chosen anew or unlinked", async () => {
    const vault = vaultWith({}, [garden({ folder: "專案/不見了", description: "" })]);
    await openAppOn(vault);
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await expect.element(page.getByText("找不到「專案/不見了」")).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: "說明" })).not.toBeInTheDocument();
    await expect.element(button("取消連結目錄")).toBeVisible();
    await userEvent.click(button("重新選擇…"));
    await chooseExisting("專案/修理書桌");
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/修理書桌");
    expect(vault.textOf("專案/修理書桌/README.md")).toBe("書桌\n");
  });

  test("the main note gone from its folder: a new one or another can be it", async () => {
    const vault = vaultWith({ "專案/菜園/計畫.md": "" }, [
      garden({ folder: "專案/菜園", description: "" }),
    ]);
    await openAppOn(vault);
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await expect.element(page.getByText("「專案/菜園」裡找不到 README.md")).toBeVisible();
    await userEvent.click(button("建立或挑一篇…"));
    await userEvent.click(dialog().getByRole("option", { name: "建立新的 README.md" }));
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toBe("");
  });

  test("the vault not listed: it is not said to be missing", async () => {
    const vault = vaultWith({}, [garden({ folder: "專案/不見了", description: "" })]);
    Object.assign(vault, {
      listTree: async () => err(new VaultAccessFailed("not now")),
    });
    await openAppOn(vault);
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await expect.element(page.getByText(/筆記庫還沒列完/)).toBeVisible();
    await expect.element(page.getByText(/找不到/)).not.toBeInTheDocument();
  });

  test("two tasks linked to one folder by two devices: it is the first one's, and the other says so", async () => {
    const vault = vaultWith({}, [
      storedTask("後連的", { folder: "專案/修理書桌" }, "2026-12-21T01:00:00.000Z"),
      storedTask("先連的", { folder: "專案/修理書桌" }, "2026-12-20T01:00:00.000Z"),
    ]);
    const { router } = await openAppOn(vault);
    await userEvent.click(page.getByRole("button", { name: /^後連的/ }));
    await expect.element(page.getByText(/已經是「先連的」的目錄/)).toBeVisible();
    await userEvent.click(button("取消連結目錄"));
    await expect.poll(() => changesOf(vault, "後連的")).toEqual([{ folder: null }]);
    await userEvent.click(page.getByRole("button", { name: /^先連的/ }));
    await expect.poll(() => addressOf(router)).toBe("/n/專案/修理書桌/README.md");
  });
});
