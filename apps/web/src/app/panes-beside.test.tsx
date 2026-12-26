// Panes side by side (窗格, AppShell in docs/design-system.md): opening one
// beside, the pane in use, closing one, and what each has of its own.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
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
import {
  addressOf,
  openCommandPalette,
  openVaultOf,
  paletteRows,
  runInPalette,
  showFileTreeIn,
  syncState,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const notice = () => page.getByRole("status", { name: "通知" });
const ready = (name: string) => expect.poll(() => textIn(name)).toBe("原本的\n");
const rowOf = (name: string) => treeRow(name).element();

describe("opening beside", () => {
  test("Ctrl+Shift and a click on a note in the sidebar opens it in a pane on the right, in use", async () => {
    const { router } = await openSideBySide(["甲.md"], ["甲.md", "乙.md"]);
    await ready("甲");
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await ready("乙");
    const [left, right] = panes().map((pane) => pane.getBoundingClientRect());
    expect(right?.left).toBe(left?.right);
    expect(right?.width).toBe(left?.width);
    await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
    expect(rowOf("乙")).toHaveAttribute("aria-current", "page");
    expect(rowOf("甲")).not.toHaveAttribute("aria-current");
    expect(rowOf("甲")).toHaveAttribute("data-open-beside");
    expect(rowOf("乙")).not.toHaveAttribute("data-open-beside");
  });

  test("so it does on 今天, and on 任務", async () => {
    await openVaultOf(["甲.md"], "/n/甲.md");
    await clickBeside(page.getByRole("link", { name: /^今天/u }));
    await expect.poll(shown).toEqual(["甲", "「2026-12-10」"]);
    await clickBeside(page.getByRole("link", { name: /^任務/u }));
    await expect.poll(shown).toEqual(["甲", "2026-12-10", "「任務」"]);
  });

  test("on a link in a note it opens beside that note; Ctrl and a click still in its place", async () => {
    const { vault } = await openSideBySide(["丙.md"], ["甲.md", "乙.md", "丙.md"]);
    vault.writeOutside("甲.md", "見[[乙]]\n");
    await clickBeside(treeRow("甲"));
    await expect.poll(() => textIn("甲")).toContain("乙");
    const link = () => paneOf("甲").querySelector(".kushi-link") ?? document.body;
    await userEvent.click(link(), { modifiers: ["ControlOrMeta", "Shift"] });
    await expect.poll(shown).toEqual(["丙", "甲", "「乙」"]);
    await userEvent.click(paneOf("乙").querySelector('[aria-label="關閉這一格"]') ?? document.body);
    await userEvent.click(link(), { modifiers: ["ControlOrMeta"] });
    await expect.poll(shown).toEqual(["丙", "「乙」"]);
  });

  test("Ctrl+Enter in the quick switcher opens beside, a note it creates too", async () => {
    const { vault } = await openSideBySide(["甲.md"], ["甲.md", "乙.md"]);
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}乙");
    await userEvent.keyboard("{ControlOrMeta>}{Enter}{/ControlOrMeta}");
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}新的");
    await userEvent.keyboard("{ControlOrMeta>}{Enter}{/ControlOrMeta}");
    await expect.poll(shown).toEqual(["甲", "乙", "「新的」"]);
    expect(vault.textOf("新的.md")).toBe("");
    await expect.poll(() => document.activeElement).toBe(editorIn("新的"));
  });

  test("with no room for one more it opens none, and says so", async () => {
    const files = ["甲.md", "乙.md", "丙.md", "丁.md"] as const;
    const { vault, router } = await openSideBySide(["甲.md", "乙.md", "丙.md"], files);
    await expect.poll(shown).toEqual(["甲", "乙", "「丙」"]);
    const text = "視窗不夠寬，放不下再多一格。關掉一格，或把視窗拉寬。";
    await clickBeside(treeRow("丁"));
    await expect.element(notice()).toHaveTextContent(text);
    expect(shown()).toEqual(["甲", "乙", "「丙」"]);
    expect(addressOf(router)).toBe("/n/丙.md");
    // Nor is a note made that would have nowhere to be.
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}沒地方");
    await userEvent.keyboard("{ControlOrMeta>}{Enter}{/ControlOrMeta}");
    await expect.poll(shown).toEqual(["甲", "乙", "「丙」"]);
    expect(vault.textOf("沒地方.md")).toBeUndefined();
  });

  test("a note open in a pane already is gone to there, however it is chosen", async () => {
    const { router } = await openSideBySide(["甲.md", "乙.md"]);
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await userEvent.click(treeRow("甲"));
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
  });
});

describe("the pane in use", () => {
  test("is the one last clicked in: what the sidebar opens takes its place, and a link takes its own", async () => {
    const { vault, router } = await openSideBySide(["甲.md"], ["甲.md", "乙.md", "丙.md", "丁.md"]);
    vault.writeOutside("乙.md", "見[[丁]]\n");
    await clickBeside(treeRow("乙"));
    await expect.poll(() => textIn("乙")).toContain("丁");
    await userEvent.click(editorIn("甲"));
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
    await userEvent.click(treeRow("丙"));
    await expect.poll(shown).toEqual(["「丙」", "乙"]);
    const link = paneOf("乙").querySelector(".kushi-link") ?? document.body;
    await userEvent.click(link, { modifiers: ["ControlOrMeta"] });
    await expect.poll(shown).toEqual(["丙", "「丁」"]);
  });

  test("has its top bar in ink and the others' fainter, the text of all the same", async () => {
    await openSideBySide(["日記/甲.md"], ["日記/甲.md", "日記/乙.md"]);
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    const inkOf = (selector: string) =>
      ["甲", "乙"].map(
        (name) => getComputedStyle(paneOf(name).querySelector(selector) ?? document.body).color,
      );
    const [faint, ink] = inkOf('[aria-label="這篇筆記的選單"]');
    expect(faint).not.toBe(ink);
    expect(inkOf(".breadcrumb-folder")).toEqual([faint, ink]);
    const [left, right] = inkOf(".kushi-line");
    expect(left).toBe(right);
    await userEvent.click(editorIn("甲"));
    await expect.poll(() => inkOf(".breadcrumb-folder")).toEqual([ink, faint]);
  });

  test("the commands are for it alone, and typing goes to it", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    await ready("乙");
    await userEvent.click(editorIn("甲"));
    await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}改過");
    await expect.poll(() => textIn("甲")).toContain("改過");
    await runInPalette("切換到下一格");
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await expect.poll(() => document.activeElement).toBe(paneOf("乙"));
    // The focus went along: undoing there takes nothing back in the other.
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await userEvent.keyboard("再");
    expect(textIn("甲")).toContain("改過");
    expect(textIn("甲")).not.toContain("再");
    await runInPalette("改名");
    await expect.poll(() => document.activeElement?.closest(".pane")).toBe(paneOf("乙"));
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" }).last()).toHaveFocus();
  });

  test("the command palette goes to the next and the one before, round the end, and closes it", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await runInPalette("切換到下一格");
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await runInPalette("切換到上一格");
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await runInPalette("關閉這一格");
    await expect.poll(shown).toEqual(["「甲」"]);
    // With one there is none to go to; and no second pane may have the same note yet.
    await openCommandPalette();
    await userEvent.keyboard("格");
    await expect.poll(paletteRows).toEqual([]);
    await userEvent.fill(page.getByRole("combobox"), ">向右");
    await expect.poll(paletteRows).toEqual([]);
  });
});

describe("each pane", () => {
  test("scrolls by itself, and is a region that says what it shows", async () => {
    const { vault } = await openSideBySide(["甲.md"], ["甲.md", "乙.md"]);
    vault.writeOutside("乙.md", "一行\n".repeat(200));
    await clickBeside(treeRow("乙"));
    await expect.poll(() => paneOf("乙").scrollHeight).toBeGreaterThan(2000);
    paneOf("乙").scrollTo(0, 500);
    expect(paneOf("甲").scrollTop).toBe(0);
    expect(scrollY).toBe(0);
    await expect.element(page.getByRole("region", { name: "第 1 格，共 2 格：甲" })).toBeVisible();
    await expect.element(page.getByRole("region", { name: "第 2 格，共 2 格：乙" })).toBeVisible();
    // Going to the other changes nothing of where it was.
    await userEvent.click(paneOf("甲").querySelector(".kushi-editor-text") ?? document.body);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    expect(paneOf("乙").scrollTop).toBe(500);
  });

  test("has a ✕ while there are two or more, which closes it without using it", async () => {
    const { vault, router } = await openSideBySide(["甲.md"], ["甲.md", "乙.md"]);
    const crosses = () => page.getByRole("button", { name: "關閉這一格" });
    await expect.poll(shown).toEqual(["「甲」"]);
    expect(crosses().elements()).toHaveLength(0);
    await clickBeside(treeRow("乙"));
    await ready("甲");
    expect(crosses().elements()).toHaveLength(2);
    await userEvent.click(editorIn("甲"));
    await userEvent.keyboard("寫");
    await userEvent.click(editorIn("乙"));
    await userEvent.click(crosses().first());
    await expect.poll(shown).toEqual(["「乙」"]);
    expect(addressOf(router)).toBe("/n/乙.md");
    // Closed, it is left as any note is: written at once.
    await expect.poll(() => vault.textOf("甲.md")).toBe("原本的寫\n");
    expect(crosses().elements()).toHaveLength(0);
  });

  test("fades and comes back with the others as someone types, and there is one sync status", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    await ready("乙");
    await userEvent.click(page.getByRole("button", { name: "側欄" }));
    const bars = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>(".top-bar"),
        (bar) => bar.dataset["immersed"],
      );
    await userEvent.click(editorIn("甲"));
    await userEvent.keyboard("打字");
    await expect.poll(bars).toEqual(["true", "true"]);
    await userEvent.hover(editorIn("乙"));
    await userEvent.hover(editorIn("甲"));
    await expect.poll(bars).toEqual(["false", "false"]);
    expect(document.querySelectorAll(".sync-status").length).toBeLessThanOrEqual(1);
    expect(syncState()).toBeUndefined();
  });
});

test("the row of a note open beside has a line at its start, in the note list too", async () => {
  await openVaultOf(["甲.md", "乙.md"], "/n/甲.md");
  const row = (name: string) => page.getByRole("link", { name: new RegExp(`^${name}`, "u") });
  await clickBeside(row("乙"));
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  expect(row("甲").element()).toHaveAttribute("data-open-beside");
  expect(getComputedStyle(row("甲").element()).boxShadow).toContain("inset");
  expect(row("乙").element()).toHaveAttribute("aria-current", "page");
});

test("with one pane nothing of several is there", async () => {
  showFileTreeIn("筆記庫");
  await openVaultOf(["甲.md"], "/n/甲.md");
  await expect.element(page.getByRole("region", { name: "甲", exact: true })).toBeVisible();
  expect(page.getByRole("separator", { name: "窗格寬度" }).elements()).toHaveLength(0);
});
