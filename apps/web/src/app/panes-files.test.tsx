// Notes renamed, moved, deleted or changed while panes (窗格) side by side
// show them, here and on another device: each pane goes on with its own.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { deleteEntry, holdingMoves } from "./delete-testing.ts";
import {
  clickBeside,
  editorIn,
  openSideBySide,
  paneOf,
  panes,
  renameRow,
  shown,
  textIn,
  treeRow,
} from "./panes-testing.ts";
import { addressOf, openVaultOf, showFileTreeIn, showOnComputer, unmountApps } from "./testing.tsx";
import { diary, hint, NOTE } from "./today-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => showFileTreeIn("日記本"));
afterEach(unmountApps);

const type = async (name: string, text: string) => {
  await userEvent.click(editorIn(name));
  await userEvent.keyboard(text);
};
const NO_NOTE = "從左邊選一篇筆記。";

describe("here", () => {
  test("a note renamed goes on in its pane, in use or not, with what was typed", async () => {
    const { vault, router, clock } = await openSideBySide(["甲.md", "乙.md"]);
    await type("甲", "寫在甲");
    await type("乙", "寫在乙");
    await renameRow("甲", "甲二.md");
    await expect.poll(shown).toEqual(["甲二", "「乙」"]);
    await expect.poll(() => textIn("甲二")).toBe("原本的寫在甲\n");
    expect(textIn("乙")).toBe("原本的寫在乙\n");
    expect(addressOf(router)).toBe("/n/乙.md");
    await type("甲二", "再寫");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲二.md")).toContain("再寫");
    expect(vault.textOf("甲.md")).toBeUndefined();
    expect(vault.textOf("乙.md")).toBe("原本的寫在乙\n");
  });

  test("a folder renamed moves the notes in every pane, one hidden too", async () => {
    showFileTreeIn("筆記庫");
    const { vault, router, clock } = await openVaultOf(
      ["專案/甲.md", "專案/乙.md", "丙.md"],
      "/n/專案/甲.md",
    );
    await clickBeside(treeRow("乙"));
    await clickBeside(treeRow("丙"));
    await expect.poll(shown).toEqual(["甲", "乙", "「丙」"]);
    await type("甲", "寫在甲");
    await type("乙", "寫在乙");
    await userEvent.click(editorIn("丙"));
    await page.viewport(920, 800);
    await expect.poll(shown).toEqual(["乙", "「丙」"]);
    await renameRow("專案", "封存");
    await expect.poll(() => vault.textOf("封存/甲.md")).toBe("原本的寫在甲\n");
    await showOnComputer();
    await expect.poll(shown).toEqual(["甲", "乙", "「丙」"]);
    await expect.poll(() => textIn("甲")).toBe("原本的寫在甲\n");
    await type("甲", "再寫");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("封存/甲.md")).toContain("再寫");
    await expect.poll(() => addressOf(router)).toBe("/n/封存/甲.md");
    expect(vault.textOf("專案/甲.md")).toBeUndefined();
    expect(vault.textOf("封存/乙.md")).toBe("原本的寫在乙\n");
  });

  test("a note deleted leaves its pane with none, and the others as they were", async () => {
    const { vault, router, clock } = await openSideBySide(["甲.md", "乙.md"]);
    await type("甲", "寫在甲");
    await type("乙", "寫在乙");
    await deleteEntry("甲");
    await expect.poll(() => panes()[0]?.textContent).toContain(NO_NOTE);
    expect(panes()).toHaveLength(2);
    expect(textIn("乙")).toBe("原本的寫在乙\n");
    expect(addressOf(router)).toBe("/n/乙.md");
    clock.advance(5000);
    await expect.poll(() => vault.textOf("乙.md")).toBe("原本的寫在乙\n");
    expect(vault.textOf("甲.md")).toBeUndefined();
    // The pane takes another.
    await userEvent.click(page.getByText(NO_NOTE));
    await userEvent.click(treeRow("乙"));
    await expect.poll(() => shown().at(-1)).toBe("「乙」");
  });

  test("a folder deleted empties every pane that shows a note in it, one hidden too; none comes back", async () => {
    showFileTreeIn("筆記庫");
    const { vault, clock } = await openVaultOf(
      ["專案/甲.md", "專案/乙.md", "丙.md"],
      "/n/專案/甲.md",
    );
    await clickBeside(treeRow("乙"));
    await clickBeside(treeRow("丙"));
    await type("甲", "寫在甲");
    await type("乙", "寫在乙");
    await userEvent.click(editorIn("丙"));
    await page.viewport(920, 800);
    await expect.poll(shown).toEqual(["乙", "「丙」"]);
    await deleteEntry("專案");
    await expect.poll(() => panes()[0]?.textContent).toContain(NO_NOTE);
    await showOnComputer();
    await expect
      .poll(() => panes().map((pane) => pane.textContent.includes(NO_NOTE)))
      .toEqual([true, true, false]);
    clock.advance(5000);
    await expect.poll(() => textIn("丙")).toBe("原本的\n");
    expect(vault.textOf("專案/甲.md")).toBeUndefined();
    expect(vault.textOf("專案/乙.md")).toBeUndefined();
  });
});

describe("the daily note of a day deleted", () => {
  const DAY_NAME = "2026-12-23";
  const dayPane = () => paneOf(DAY_NAME);
  const rowOf = (name: string) =>
    page.getByRole("complementary").getByRole("link", { name: new RegExp(`^${name}`, "u") });
  /** The daily note in a pane, and another note, in use, beside it. */
  const besideOther = async (vault: MemoryVault) => {
    const opened = await openAppOn(vault, `/n/${NOTE}`);
    await expect.poll(() => textIn(DAY_NAME)).toBe("寫過了\n");
    await clickBeside(rowOf("別的"));
    await expect.poll(shown).toEqual([DAY_NAME, "「別的」"]);
    return opened;
  };
  /** Deletes the daily note from its row in the note list. */
  const deleteDaily = async () => {
    await userEvent.click(rowOf(DAY_NAME), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除/u }));
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除" }));
  };

  test("in a pane not in use it shows the day there, and the focus stays where it is", async () => {
    const vault = diary({ [NOTE]: "寫過了\n", "別的.md": "別的\n" });
    const { router } = await besideOther(vault);
    await deleteDaily();
    await expect.poll(() => vault.textOf(NOTE)).toBeUndefined();
    await expect.element(hint()).toBeVisible();
    await expect.poll(shown).toEqual([DAY_NAME, "「別的」"]);
    expect(addressOf(router)).toBe("/n/別的.md");
    await expect.poll(() => dayPane().querySelector(".kushi-editor-text")).not.toBeNull();
    expect(dayPane().contains(document.activeElement)).toBe(false);
  });

  test("with text typed while it moved, it stays with that, to be put back", async () => {
    const vault = diary({ [NOTE]: "寫過了\n" });
    const { held, moving, release } = holdingMoves(vault);
    const { router } = await openAppOn(held, `/n/${NOTE}`);
    await expect.poll(() => textIn(DAY_NAME)).toBe("寫過了\n");
    await deleteDaily();
    await expect.poll(moving).toBe(true);
    await type(DAY_NAME, "{ControlOrMeta>}{Home}{/ControlOrMeta}又");
    await expect.poll(() => textIn(DAY_NAME)).toBe("又寫過了\n");
    const editor = editorIn(DAY_NAME);
    release();
    await userEvent.click(page.getByRole("button", { name: "存回原處" }));
    await expect.poll(() => vault.textOf(NOTE)).toBe("又寫過了\n");
    expect(addressOf(router)).toBe(`/n/${NOTE}`);
    expect(textIn(DAY_NAME)).toBe("又寫過了\n");
    expect(editorIn(DAY_NAME)).toBe(editor);
  });
});

describe("on another device", () => {
  const NOW = new Date(2026, 11, 10, 22, 0);
  const files = { "甲.md": "甲的\n", "乙.md": "乙的\n" };

  test("a note changed is read in its pane, while the one in use is typed in", async () => {
    const there = await openWithPhone(files, "/n/甲.md", NOW);
    await clickBeside(treeRow("乙"));
    await type("乙", "寫");
    await there.changeThere(notePath("甲.md"), () => "別處改的\n");
    await expect.poll(() => textIn("甲")).toBe("別處改的\n");
    expect(textIn("乙")).toBe("乙的寫\n");
    there.clock.advance(1000);
    await expect.poll(async () => (await there.onServer(notePath("乙.md")))?.text).toBe("乙的寫\n");
    expect(await there.filesOnServer()).toEqual(["乙.md", "甲.md"]);
  });

  test("a note deleted, in a pane not in use, says so there alone, and does not come back", async () => {
    const there = await openWithPhone(files, "/n/甲.md", NOW);
    await clickBeside(treeRow("乙"));
    await expect.poll(() => textIn("乙")).toBe("乙的\n");
    const version = (await there.onServer(notePath("甲.md")))?.version;
    if (version !== undefined) await there.phone.deleteFile(notePath("甲.md"), version);
    await expect.element(page.getByRole("status", { name: "通知" })).toMatchTextContent(/「甲」/u);
    await userEvent.click(page.getByRole("button", { name: "關閉", exact: true }));
    await expect.poll(() => panes()[0]?.textContent).toContain(NO_NOTE);
    expect(shown().at(-1)).toBe("「乙」");
    expect(addressOf(there.router)).toBe("/n/乙.md");
    await type("乙", "寫");
    there.clock.advance(5000);
    await expect.poll(async () => (await there.onServer(notePath("乙.md")))?.text).toBe("乙的寫\n");
    expect(await there.filesOnServer()).toEqual(["乙.md"]);
  });

  test("a note renamed keeps what is typed in the other pane, and nothing is made at its old place", async () => {
    const there = await openWithPhone(files, "/n/甲.md", NOW);
    await clickBeside(treeRow("乙"));
    await type("乙", "寫");
    await there.renameThere(notePath("甲.md"), notePath("新甲.md"));
    await expect.element(treeRow("新甲")).toBeVisible();
    there.clock.advance(5000);
    await expect.poll(async () => (await there.onServer(notePath("乙.md")))?.text).toBe("乙的寫\n");
    expect(await there.filesOnServer()).toEqual(["乙.md", "新甲.md"]);
    expect(paneOf("乙").dataset["used"]).toBe("true");
  });
});
