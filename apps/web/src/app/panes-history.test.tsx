// Panes side by side (窗格) and the browser's back and forward (ADR 0025):
// each goes to the pane that changed.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  clickBeside,
  editorIn,
  openSideBySide,
  paneOf,
  renameRow,
  shown,
  textIn,
  treeRow,
} from "./panes-testing.ts";
import { addressOf, openVaultOf, showFileTreeIn, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const FILES = ["甲.md", "乙.md", "丙.md", "丁.md"] as const;

test("back and forward undo and redo what each pane opened, wherever the person was since", async () => {
  const { router } = await openSideBySide(["甲.md", "乙.md"], FILES);
  const { history } = router;
  await userEvent.click(editorIn("甲"));
  await userEvent.click(treeRow("丙"));
  await expect.poll(shown).toEqual(["「丙」", "乙"]);
  await userEvent.click(editorIn("乙"));
  await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
  await userEvent.click(treeRow("丁"));
  await expect.poll(shown).toEqual(["丙", "「丁」"]);
  // Two things opened are two entries: going to a pane, and opening one, made none.
  expect(history.length).toBe(3);

  history.back();
  await expect.poll(shown).toEqual(["丙", "「乙」"]);
  await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
  history.back();
  await expect.poll(shown).toEqual(["「甲」", "乙"]);
  await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
  history.forward();
  await expect.poll(shown).toEqual(["「丙」", "乙"]);
  await expect.poll(() => addressOf(router)).toBe("/n/丙.md");
  history.forward();
  await expect.poll(shown).toEqual(["丙", "「丁」"]);
  await expect.poll(() => addressOf(router)).toBe("/n/丁.md");
  expect(history.length).toBe(3);
});

test("back to what a pane closed since showed is in the one in use; the one closed stays so", async () => {
  const { router } = await openSideBySide(["甲.md", "乙.md"], FILES);
  await userEvent.click(treeRow("丁"));
  await expect.poll(shown).toEqual(["甲", "「丁」"]);
  await userEvent.click(page.getByRole("button", { name: "關閉這一格" }).last());
  await expect.poll(shown).toEqual(["「甲」"]);
  await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
  router.history.back();
  await expect.poll(shown).toEqual(["「乙」"]);
  await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
});

test("closing the pane in use has the one that gets its room in use, and no entry of its own", async () => {
  const { router } = await openSideBySide(["甲.md", "乙.md", "丙.md"]);
  await userEvent.click(editorIn("乙"));
  await expect.poll(shown).toEqual(["甲", "「乙」", "丙"]);
  const { length } = router.history;
  await userEvent.click(paneOf("乙").querySelector('[aria-label="關閉這一格"]') ?? document.body);
  await expect.poll(shown).toEqual(["「甲」", "丙"]);
  await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
  await userEvent.click(page.getByRole("button", { name: "關閉這一格" }).first());
  await expect.poll(shown).toEqual(["「丙」"]);
  expect(router.history.length).toBe(length);
});

test("the task page and a day are gone back to in their pane too", async () => {
  const { router } = await openSideBySide(["甲.md", "乙.md"], FILES);
  await userEvent.click(page.getByRole("link", { name: /^任務/u }));
  await expect.poll(shown).toEqual(["甲", "「任務」"]);
  await userEvent.click(page.getByRole("link", { name: /^今天/u }));
  await expect.poll(shown).toEqual(["甲", "「2026-12-10」"]);
  await clickBeside(treeRow("丙"));
  router.history.back();
  await expect.poll(shown).toEqual(["甲", "「任務」", "丙"]);
  router.history.back();
  await expect.poll(shown).toEqual(["甲", "「乙」", "丙"]);
});

test("back and forward find a note renamed since, and one in a folder renamed, where they are now", async () => {
  showFileTreeIn("筆記庫");
  const { router } = await openVaultOf(["甲.md", "專案/乙.md", "丙.md", "丁.md"], "/n/甲.md");
  await userEvent.click(treeRow("專案"));
  await userEvent.click(treeRow("乙"));
  await clickBeside(treeRow("丙"));
  await userEvent.click(editorIn("乙"));
  await userEvent.click(treeRow("丁"));
  await expect.poll(shown).toEqual(["「丁」", "丙"]);
  await renameRow("甲", "甲二.md");
  await renameRow("專案", "封存");
  await userEvent.click(editorIn("丙"));
  router.history.back();
  await expect.poll(shown).toEqual(["「乙」", "丙"]);
  await expect.poll(() => textIn("乙")).toBe("原本的\n");
  await expect.poll(() => addressOf(router)).toBe("/n/封存/乙.md");
  router.history.back();
  await expect.poll(shown).toEqual(["「甲二」", "丙"]);
  await expect.poll(() => textIn("甲二")).toBe("原本的\n");
  router.history.forward();
  await expect.poll(() => textIn("乙")).toBe("原本的\n");
});
