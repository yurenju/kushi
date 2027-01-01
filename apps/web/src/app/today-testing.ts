// Opening today and writing its daily note, for the tests of both.
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import { filesIn } from "@kushi/core/core/vault/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { textsOf } from "./testing.tsx";

export const SETTINGS = ".kushi/settings.json";
export const NOTE = "日記/2026-12-23.md";
export const DAY = "/day/2026-12-23";

export const settings = (
  daily: Readonly<Record<string, unknown>> = { folder: "日記" },
  more: Readonly<Record<string, unknown>> = {},
) =>
  JSON.stringify({ version: 1, changedAt: "2026-12-20T09:00:00.000Z", dailyNotes: daily, ...more });

/** A vault whose daily notes are in 日記, with one of another day and a task for today. */
export const diary = (files: Readonly<Record<string, string>> = {}) =>
  vaultOf({
    "日記/2026-12-22.md": "昨天的\n",
    [SETTINGS]: settings(),
    ".kushi/tasks.json": tasksFileText([storedTask("訂旅館", { day: "2026-12-23" })]),
    ...files,
  });

export const treeOf = async (vault: MemoryVault) => {
  const listed = await vault.listTree();
  return listed._tag === "Ok" ? listed.value : panic("the vault does not list");
};
export const filesOf = async (vault: MemoryVault) =>
  filesIn(await treeOf(vault)).map(({ path }) => path);

export const sidebar = () => page.getByRole("complementary");
export const entry = () => sidebar().getByRole("link", { name: /^今天/ });
export const hint = () => page.getByText(/^還沒有這一天的筆記。/);
export const editorText = () => document.querySelector(".kushi-editor-text")?.textContent;
export const notices = () => textsOf(".notice").join("");
/** The empty editor of a day with no note, ready to be typed in. */
export const ready = async () => {
  await expect.element(hint()).toBeVisible();
  await expect.poll(() => document.activeElement?.className).toContain("kushi-editor-text");
};
/** Ends immersion, which holds an info notice back. */
export const moveTheMouse = async () => {
  await mouse.move(300, 300);
  await mouse.move(310, 310);
};
/** Types at the caret, wherever it is. */
export const typeOn = async (text: string) => {
  await userEvent.keyboard(text);
};
