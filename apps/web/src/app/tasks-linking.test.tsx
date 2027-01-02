// Linking a task to a folder (連結目錄): its description moves to the folder's
// main note (主筆記). What else can fail or change on the way, and what comes of
// it: core's link-folder.test.ts.
import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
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
import { inChromium } from "../editor/view/testing.ts";
import { addressOf, comeBack, textsOf, unmountApps, untilShown } from "./testing.tsx";
import { editorText, notices, SETTINGS } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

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
const nameBox = () => dialog().getByRole("textbox", { name: "新目錄的名稱" });
const button = (name: string) => page.getByRole("button", { name, exact: true });
/** 連結目錄… in the ⋯ of the task `title`. */
const chooseLink = async (title = "陽台種菜") => {
  const row = page.getByRole("listitem").filter({ hasText: title });
  await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
  await userEvent.click(page.getByRole("menuitem", { name: "連結目錄…" }));
  await expect.element(dialog().getByRole("combobox")).toHaveFocus();
};
/** To the second step, 建立新的目錄…. */
const toNew = async () => {
  await userEvent.click(dialog().getByRole("option", { name: "建立新的目錄…" }));
  await expect.element(nameBox()).toBeVisible();
};
const whereButton = (name: RegExp) => dialog().getByRole("button", { name });
/** The folders listed, without what is said beside them. */
const foldersListed = () => textsOf("dialog[open] .choice-dialog-path");
const make = () => userEvent.click(dialog().getByRole("button", { name: "建立並連結" }));
const chooseExisting = async (folder: string) => {
  await userEvent.click(dialog().getByRole("option", { name: new RegExp(`^${folder}( |$)`) }));
};
const taskNow = (vault: MemoryVault) => storedFile(vault).tasks[0];

describe("a new folder", () => {
  test("is called as the task, has the description in its main note, and opens there to be written in", async () => {
    const { vault, router } = await openAppOn(vaultWith());
    await chooseLink();
    await toNew();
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

  test("can be called something else; a name taken gets a number, or is said to be", async () => {
    const vault = vaultWith({ "專案/陽台種菜/筆記.md": "" });
    await openAppOn(vault);
    await chooseLink();
    await toNew();
    await expect.element(nameBox()).toHaveValue("陽台種菜 2");
    await userEvent.fill(nameBox(), "修理書桌");
    await expect.element(nameBox()).toHaveAccessibleDescription("這個目錄裡已經有「修理書桌」。");
    await expect.element(dialog().getByRole("button", { name: "建立並連結" })).toBeDisabled();
    await userEvent.fill(nameBox(), "菜園");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => vault.textOf("專案/菜園/README.md")).toContain("自己種的菜");
  });

  test("shows what it will create, and where, as the name and the place change", async () => {
    await openAppOn(vaultWith({ "專案/2026/年度.md": "" }));
    await chooseLink();
    await toNew();
    const preview = dialog().getByRole("list", { name: "會建立" });
    await expect.element(preview).toMatchTextContent(/^專案陽台種菜新的README\.md$/);
    await userEvent.fill(nameBox(), "菜園");
    await userEvent.click(whereButton(/^建立在哪個目錄裡 專案 更改…/));
    await userEvent.click(dialog().getByRole("option", { name: "專案/2026" }));
    await expect.element(preview).toMatchTextContent(/^專案\/2026菜園新的README\.md$/);
  });

  test("put elsewhere this time is made there, and the default stays as it was", async () => {
    const vault = vaultWith();
    await openAppOn(vault);
    await chooseLink();
    await toNew();
    await expect.element(dialog().getByText(/只有這次/)).not.toBeInTheDocument();
    await userEvent.click(whereButton(/^建立在哪個目錄裡/));
    await expect
      .element(page.getByRole("heading", { name: "「陽台種菜」要建立在哪個目錄裡？" }))
      .toBeVisible();
    await expect
      .element(dialog().getByText("會在選的目錄裡建立新的目錄，只影響這一次"))
      .toBeVisible();
    await expect.element(dialog().getByRole("option", { name: "專案 預設" })).toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "建立在這裡" })).toBeVisible();
    await userEvent.click(dialog().getByRole("option", { name: "資料", exact: true }));
    await expect
      .element(dialog().getByText("只有這次放在這裡，預設的「專案」不變。"))
      .toBeVisible();
    await make();
    await expect.poll(() => vault.textOf("資料/陽台種菜/README.md")).toContain("自己種的菜");
    await expect.poll(() => taskNow(vault)?.folder).toBe("資料/陽台種菜");
    expect(vault.textOf(SETTINGS)).toBe(settings({ folder: "專案" }));
  });

  test("with the default gone, that is said; another is for this time only", async () => {
    const vault = vaultWith({}, [garden()], { folder: "不見了" });
    await openAppOn(vault);
    await chooseLink();
    await toNew();
    await expect.element(dialog().getByText(/^找不到「不見了」/)).toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "建立並連結" })).toBeDisabled();
    await userEvent.click(whereButton(/^建立在哪個目錄裡/));
    await userEvent.click(dialog().getByRole("option", { name: "專案", exact: true }));
    await expect.element(dialog().getByText(/^找不到/)).not.toBeInTheDocument();
    await make();
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/陽台種菜");
    expect(vault.textOf(SETTINGS)).toBe(settings({ folder: "不見了" }));
  });

  test("上一步 and Esc go one step back, what was typed and chosen kept; from the first, it closes", async () => {
    await openAppOn(vaultWith());
    await chooseLink();
    await toNew();
    await userEvent.fill(nameBox(), "菜園");
    await userEvent.click(whereButton(/^建立在哪個目錄裡/));
    await userEvent.click(dialog().getByRole("option", { name: "資料", exact: true }));
    await userEvent.click(whereButton(/^建立在哪個目錄裡/));
    await userEvent.click(dialog().getByRole("button", { name: "上一步" }));
    await expect.element(nameBox()).toHaveValue("菜園");
    await userEvent.click(dialog().getByRole("button", { name: "上一步" }));
    await expect.element(dialog().getByRole("combobox")).toHaveFocus();
    await toNew();
    await expect.element(nameBox()).toHaveValue("菜園");
    await expect.element(whereButton(/^建立在哪個目錄裡 資料/)).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog().getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog()).not.toBeInTheDocument();
  });

  test("with nowhere chosen to put it, that is asked first, and kept", async () => {
    const vault = vaultWith({}, [garden()], {});
    await openAppOn(vault);
    await chooseLink();
    await toNew();
    await expect.element(dialog().getByRole("button", { name: "建立並連結" })).toBeDisabled();
    await userEvent.click(dialog().getByRole("button", { name: /^建立在哪個目錄裡 還沒選/ }));
    await expect
      .element(dialog().getByText("會在選的目錄裡建立新的目錄，選好之後會記住"))
      .toBeVisible();
    await userEvent.click(dialog().getByRole("option", { name: "專案", exact: true }));
    await expect
      .element(dialog().getByRole("button", { name: /^建立在哪個目錄裡 專案/ }))
      .toBeVisible();
    await make();
    await expect.poll(() => vault.textOf(README)).toContain("自己種的菜");
    await expect.poll(() => vault.textOf(SETTINGS)).toContain('"folder": "專案"');
  });

  test("goes to the vault's top level when that is chosen, in a vault with no folder too", async () => {
    const vault = vaultOf({
      [taskStorePath]: tasksFileText([garden({ description: "想吃自己種的菜" })]),
    });
    await openAppOn(vault);
    await chooseLink();
    await toNew();
    await userEvent.click(dialog().getByRole("button", { name: /^建立在哪個目錄裡 還沒選/ }));
    await userEvent.click(dialog().getByRole("option", { name: "/ 筆記庫最上層" }));
    await expect
      .element(dialog().getByRole("button", { name: /^建立在哪個目錄裡 筆記庫最上層/ }))
      .toBeVisible();
    await make();
    await expect.poll(() => vault.textOf("陽台種菜/README.md")).toBe("想吃自己種的菜\n");
    await expect.poll(() => taskNow(vault)?.folder).toBe("陽台種菜");
  });

  test("made, but the tasks broken meanwhile: nothing is lost, and 再試一次 puts there the description it has then, once", async () => {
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
    await toNew();
    await make();
    await expect.poll(notices).toContain("沒有連結目錄");
    vault.writeOutside(
      taskStorePath,
      text.replaceAll("想吃到自己種的菜。", "想吃到自己種的菜。，順便種香草"),
    );
    await userEvent.click(button("再試一次").last());
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/陽台種菜");
    expect(vault.textOf(README)?.match(/自己種的菜/g)).toHaveLength(1);
    expect(vault.textOf(README)).toContain("想吃到自己種的菜。，順便種香草\n");
  });
});

describe("a folder already there", () => {
  test("whose main note, in whatever case, is open: what is typed there is kept, and the text shows", async () => {
    const vault = vaultWith({ "專案/菜園/Readme.md": "原本的內容\n" }, [
      garden({ day: "2026-12-23" }),
    ]);
    const { router } = await openAppOn(vault, "/n/專案/菜園/Readme.md");
    await expect.poll(editorText).toContain("原本的內容");
    await userEvent.click(page.getByRole("main").getByText("原本的內容"));
    await userEvent.keyboard("{Home}剛打的");
    await router.navigate({ to: "/tasks" });
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.poll(editorText).toMatch(/剛打的原本的內容.*自己種的菜/s);
    expect(vault.textOf("專案/菜園/Readme.md")).toMatch(/^剛打的原本的內容\n\n想吃到/);
  });

  test("is what the task is linked to, with a new main note when it has none; nothing else changes", async () => {
    const files = {
      "專案/菜園/計畫.md": "計畫內容\n",
      "專案/菜園/菜園.md": "",
      "範本.md": "## 為什麼\n",
    };
    const vault = vaultWith(files, [garden({ description: "想吃自己種的菜" })], {
      folder: "專案",
      template: "範本.md",
    });
    const { router } = await openAppOn(vault);
    await chooseLink();
    await chooseExisting("專案/菜園");
    await expect.poll(() => addressOf(router)).toBe("/n/專案/菜園/README.md");
    await expect.poll(() => taskNow(vault)?.folder).toBe("專案/菜園");
    expect(vault.textOf("專案/菜園/README.md")).toBe("## 為什麼\n\n想吃自己種的菜\n");
    for (const [path, text] of Object.entries(files)) expect(vault.textOf(path)).toBe(text);
    expect(vault.textOf("專案/菜園/陽台種菜/README.md")).toBeUndefined();
  });

  test("is found by typing, 建立新的目錄… always first and chosen when nothing is found", async () => {
    await openAppOn(vaultWith({ "專案/菜園/計畫.md": "" }));
    await chooseLink();
    const chosen = () => dialog().getByRole("option", { selected: true });
    const action = (name: string) => dialog().getByRole("button", { name, exact: true });
    const about = dialog().getByText("已有的目錄：選了就直接連結，沒有 README.md 會加一篇");
    await expect.element(chosen()).toHaveAccessibleName("建立新的目錄…");
    await expect.element(action("下一步")).toBeVisible();
    await expect.element(about).toBeVisible();
    expect(foldersListed()).toEqual(["專案", "專案/修理書桌", "專案/菜園", "資料"]);
    await userEvent.keyboard("菜");
    await expect.element(chosen()).toHaveAccessibleName("專案/菜園");
    await expect.element(action("連結")).toBeEnabled();
    await expect.element(dialog().getByRole("option", { name: "建立新的目錄…" })).toBeVisible();
    await userEvent.keyboard("沒有這個");
    await expect.element(chosen()).toHaveAccessibleName("建立新的目錄…");
    await expect.element(action("下一步")).toBeVisible();
    await expect.element(dialog().getByText("沒有相符的目錄")).toBeVisible();
    await expect.element(about).toBeVisible();
    await userEvent.clear(dialog().getByRole("combobox"));
    await expect.element(chosen()).toHaveAccessibleName("建立新的目錄…");
    expect(foldersListed()).toHaveLength(4);
  });

  test("is still the one chosen when others are listed before it meanwhile", async () => {
    const vault = vaultWith({ "專案/菜園/計畫.md": "" });
    await openAppOn(vault);
    await chooseLink();
    const chosen = () => dialog().getByRole("option", { selected: true });
    const appears = async (folder: string) => {
      vault.writeOutside(`${folder}/a.md`, "");
      comeBack();
      await expect.poll(foldersListed).toContain(folder);
    };
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await expect.element(chosen()).toHaveAccessibleName("專案/修理書桌");
    await appears("專案/2026");
    await expect.element(chosen()).toHaveAccessibleName("專案/修理書桌");
    await userEvent.keyboard("菜");
    await expect.element(chosen()).toHaveAccessibleName("專案/菜園");
    await appears("專案/2026/菜");
    await expect.element(chosen()).toHaveAccessibleName("專案/菜園");
  });

  test("and a new one can each be linked with the keyboard alone", async () => {
    const vault = vaultWith({}, [garden(), storedTask("訂旅館")]);
    const { router } = await openAppOn(vault);
    await chooseLink();
    await userEvent.keyboard("資料{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/資料/README.md");
    await router.navigate({ to: "/tasks" });
    await chooseLink("訂旅館");
    await userEvent.keyboard("{Enter}");
    await expect.element(nameBox()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/專案/訂旅館/README.md");
  });

  test.runIf(inChromium)(
    "is not chosen by the Enter that ends what an input method composes",
    async () => {
      const vault = vaultWith();
      await openAppOn(vault);
      await chooseLink();
      await cdp().send("Input.imeSetComposition", {
        ...{ text: "ㄗㄌㄧㄠˋ", selectionStart: 5, selectionEnd: 5 },
      });
      await cdp().send("Input.dispatchKeyEvent", {
        ...{ type: "rawKeyDown", key: "Process", code: "Enter" },
        ...{ windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 },
      });
      await cdp().send("Input.insertText", { text: "資料" });
      await expect.element(dialog().getByRole("combobox")).toHaveValue("資料");
      await expect
        .element(dialog().getByRole("option", { selected: true }))
        .toHaveAccessibleName("資料");
      expect(taskNow(vault)?.folder).toBeUndefined();
    },
  );

  test("of another task cannot be chosen, and says whose it is", async () => {
    const vault = vaultWith({}, [garden(), storedTask("修理書桌", { folder: "專案/修理書桌" })]);
    await openAppOn(vault);
    await chooseLink();
    const option = dialog().getByRole("option", { name: /^專案\/修理書桌/ });
    await expect.element(option).toHaveAttribute("aria-disabled", "true");
    await userEvent.fill(dialog().getByRole("combobox"), "修理");
    await expect.element(dialog().getByText("「修理書桌」已經連結這個目錄。")).toBeVisible();
  });

  test("offline on a server's vault, it can be linked too, with a new main note", async () => {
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
    await toNew();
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

  test("the main note gone from its folder: one press makes a new one and opens it", async () => {
    const vault = vaultWith(
      { "專案/菜園/計畫.md": "計畫\n", "範本.md": "## 為什麼\n" },
      [garden({ folder: "專案/菜園", description: "" })],
      { template: "範本.md" },
    );
    const { router } = await openAppOn(vault);
    await userEvent.click(page.getByRole("button", { name: /^陽台種菜/ }));
    await expect.element(page.getByText("「專案/菜園」裡找不到 README.md")).toBeVisible();
    await userEvent.click(button("建立 README.md"));
    await expect.poll(() => addressOf(router)).toBe("/n/專案/菜園/README.md");
    expect(vault.textOf("專案/菜園/README.md")).toBe("## 為什麼\n");
    expect(vault.textOf("專案/菜園/計畫.md")).toBe("計畫\n");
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
