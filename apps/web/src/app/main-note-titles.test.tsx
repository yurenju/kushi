// Where notes are listed by name, a main note (主筆記) is called as its task
// is, and a link to it is written with its whole path.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { addressOf, comeBack, textsOf, unmountApps } from "./testing.tsx";
import { editorText } from "./today-testing.ts";

afterEach(unmountApps);

const FOLDER = "專案/陽台種菜";
const README = `${FOLDER}/README.md`;
const TITLE = "把陽台變成菜園";
const task = () => storedTask(TITLE, { folder: FOLDER });
/** A vault with one README, a task's main note, and `files` besides. */
const vaultWith = (files: Readonly<Record<string, string>> = {}, tasks = [task()]) =>
  vaultOf({ [README]: "為什麼\n", [taskStorePath]: tasksFileText(tasks), ...files });

const main = () => page.getByRole("main");
const listed = () => textsOf(".note-list-name");
const rename = async (typed: string) => {
  await userEvent.click(main().getByRole("button", { name: TITLE, exact: true }));
  await userEvent.keyboard(`${typed}{Enter}`);
};
const unlink = async () => {
  await userEvent.click(main().getByRole("button", { name: "這個任務的選單" }));
  await userEvent.click(page.getByRole("menuitem", { name: "取消連結目錄" }));
};

describe("the note list", () => {
  test("has the task's title and the folder; any other README as before", async () => {
    await openAppOn(vaultWith({ "專案/搬家/README.md": "" }), "/");
    await expect.poll(() => new Set(listed())).toEqual(new Set([TITLE, "README", "想法"]));
    expect(textsOf(`[data-note-path="${README}"] .note-list-folder-said`)).toEqual([
      "專案 / 陽台種菜",
    ]);
  });

  test("has the titles once the tasks, out of reach at first, can be read on coming back", async () => {
    const memory = vaultWith();
    let offline = true;
    const vault: MemoryVault = {
      ...memory,
      readNote: async (path) =>
        offline && path === taskStorePath
          ? err(new VaultAccessFailed(new Error("offline")))
          : memory.readNote(path),
    };
    await openAppOn(vault, "/");
    await expect.poll(listed).toContain("README");
    offline = false;
    comeBack();
    await expect.poll(listed).toContain(TITLE);
  });

  test("follows the task as it is renamed and unlinked", async () => {
    await openAppOn(vaultWith(), `/n/${README}`);
    await expect.poll(listed).toContain(TITLE);
    await rename("二");
    await expect.poll(listed).toContain(`${TITLE}二`);
    await unlink();
    await expect.poll(listed).toContain("README");
    expect(listed()).not.toContain(`${TITLE}二`);
  });
});

describe("the quick switcher", () => {
  const options = () =>
    Array.from(
      document.querySelectorAll("dialog[open] [role=option]:not(.quick-switcher-create)"),
      (option) =>
        [".quick-switcher-name", ".quick-switcher-folder"].map(
          (part) => option.querySelector(part)?.textContent,
        ),
    );
  const openSwitcher = async () => {
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
    await expect.element(page.getByRole("dialog", { name: "快速切換" })).toBeVisible();
  };

  test("finds a main note by its title and by README, and says the title and the folder", async () => {
    const { router } = await openAppOn(vaultWith({ "專案/搬家/README.md": "" }), "/");
    await expect.poll(listed).toContain(TITLE);
    await openSwitcher();
    await userEvent.keyboard("菜園");
    await expect.poll(options).toEqual([[TITLE, FOLDER]]);
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}readme");
    await expect
      .poll(() => new Set(options()))
      .toEqual(
        new Set([
          [TITLE, FOLDER],
          ["README", "專案/搬家"],
        ]),
      );
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}菜園{Enter}");
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
  });

  test("lists it by its title among the recent notes, as it is called now", async () => {
    await openAppOn(vaultWith(), `/n/${README}`);
    await rename("二");
    await userEvent.click(page.getByRole("link", { name: /想法/ }));
    await expect.poll(editorText).toContain("想法");
    await openSwitcher();
    await expect.poll(options).toEqual([[`${TITLE}二`, FOLDER]]);
  });
});

describe("the title of the browser's tab", () => {
  test("is the task's and the folder while its main note is open, and follows the task", async () => {
    document.title = "Kushi";
    await openAppOn(vaultWith(), `/n/${README}`);
    await expect.poll(() => document.title).toBe(`${TITLE} · ${FOLDER}`);
    await rename("二");
    await expect.poll(() => document.title).toBe(`${TITLE}二 · ${FOLDER}`);
    await userEvent.click(page.getByRole("link", { name: /想法/ }));
    await expect.poll(() => document.title).toBe("Kushi");
  });

  test("is as before for a README no task is linked to", async () => {
    document.title = "Kushi";
    await openAppOn(vaultWith({}, []), `/n/${README}`);
    await expect.poll(editorText).toContain("為什麼");
    expect(document.title).toBe("Kushi");
  });
});

describe("the link suggestions", () => {
  const suggested = () => textsOf(".kushi-link-suggestions:popover-open [role=option]");
  const suggestions = () =>
    Array.from(
      document.querySelectorAll(".kushi-link-suggestions:popover-open [role=option]"),
      (option) => Array.from(option.children, ({ textContent }) => textContent),
    );
  const typeLink = async (query: string) => {
    const editor = document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor");
    editor.focus();
    await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}[[[[${query}`);
  };

  test("say the title and the folder, and write the whole path, which stays right with another README", async () => {
    const { vault, clock } = await openAppOn(vaultWith(), "/n/想法.md");
    await expect.poll(editorText).toContain("想法");
    await expect.poll(listed).toContain(TITLE);
    await typeLink("菜園");
    await expect.poll(suggestions).toEqual([[TITLE, FOLDER]]);
    await userEvent.keyboard("{Enter}");
    clock.advance(2_000);
    await expect.poll(() => vault.textOf("想法.md")).toContain(`[[${FOLDER}/README]]`);
    vault.writeOutside("README.md", "別的\n");
    comeBack();
    await expect.poll(listed).toContain("README");
    await userEvent.click(page.getByRole("link", { name: /^README/ }));
    await expect.poll(editorText).toContain("別的");
    await userEvent.click(page.getByRole("link", { name: /^想法/ }));
    await expect.poll(editorText).toContain("想法");
    await userEvent.click(main().getByText(`${FOLDER}/README`), { modifiers: ["ControlOrMeta"] });
    await expect.element(page.getByRole("heading", { name: TITLE, level: 1 })).toBeVisible();
  });

  test("find it by README too; one no task is linked to is said as before", async () => {
    await openAppOn(vaultWith({}, []), "/n/想法.md");
    await expect.poll(editorText).toContain("想法");
    await typeLink("readme");
    await expect.poll(suggested).toEqual(["README"]);
    unmountApps();
    await openAppOn(vaultWith(), "/n/想法.md");
    await expect.poll(listed).toContain(TITLE);
    await typeLink("readme");
    await expect.poll(suggestions).toEqual([[TITLE, FOLDER]]);
  });
});
