// Notes renamed, moved, deleted or changed while panes (窗格) side by side
// show them, here and on another device: each pane goes on with its own.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { deleteEntry } from "./delete-testing.ts";
import {
  clickBeside,
  editorIn,
  openSideBySide,
  paneOf,
  panes,
  shown,
  textIn,
  treeRow,
} from "./panes-testing.ts";
import { addressOf, openVaultOf, showFileTreeIn, showOnComputer, unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => showFileTreeIn("日記本"));
afterEach(unmountApps);

const nameBox = () => page.getByRole("textbox", { name: "新的名稱" });
/** Renames the file or the folder of the row `from`; its name is typed whole. */
const rename = async (from: string, to: string) => {
  await userEvent.click(treeRow(from), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /改名/u }));
  await userEvent.fill(nameBox(), to);
  await userEvent.keyboard("{Enter}");
};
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
    await rename("甲", "甲二.md");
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
    await rename("專案", "封存");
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
