// Several panes (窗格) side by side, for the tests of them: what each shows, and how one is opened beside.
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { openVaultOf, showFileTreeIn } from "./testing.tsx";

/** The panes on screen, from the left. */
export const panes = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(".pane")).filter((pane) =>
    pane.checkVisibility(),
  );

/** The pane on screen that shows the note called `name`. */
export const paneOf = (name: string): HTMLElement =>
  panes().find((pane) => nameIn(pane) === name) ?? panic(`no pane shows ${name}`);

/** What `pane` is called for a screen reader, without which one of how many it is. */
const nameIn = (pane: HTMLElement): string =>
  (pane.getAttribute("aria-label") ?? "").replace(/^第 \d+ 格，共 \d+ 格：/u, "");

/** What the panes on screen show, from the left, the one in use in 「」. */
export const shown = (): string[] =>
  panes().map((pane) => {
    const name = nameIn(pane);
    return pane.dataset["used"] === "true" ? `「${name}」` : name;
  });

/** The text of the note in the pane that shows `name`. */
export const textIn = (name: string): string =>
  Array.from(paneOf(name).querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");

export const editorIn = (name: string): HTMLElement =>
  paneOf(name).querySelector<HTMLElement>(".kushi-editor-text") ?? panic(`no editor on ${name}`);

export const treeRow = (name: string) => page.getByRole("treeitem", { name, exact: true });

/** Clicks with Ctrl+Shift, ⌘⇧ on macOS. */
export const clickBeside = (target: Parameters<typeof userEvent.click>[0]) =>
  userEvent.click(target, { modifiers: ["ControlOrMeta", "Shift"] });

/** Opens the app on `files`, with the file tree, the first in a pane and each of the others beside the one before. */
export const openSideBySide = async (
  [first, ...others]: readonly [string, ...string[]],
  files: readonly string[] = [first, ...others],
) => {
  showFileTreeIn("筆記庫");
  const opened = await openVaultOf(files, `/n/${first}`);
  for (const file of others) await clickBeside(treeRow(file.replace(/\.md$/u, "")));
  return opened;
};

/** Renames the file or the folder of the tree's row `from`; its name is typed whole. */
export const renameRow = async (from: string, to: string) => {
  await userEvent.click(treeRow(from), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /改名/u }));
  await userEvent.fill(page.getByRole("textbox", { name: "新的名稱" }), to);
  await userEvent.keyboard("{Enter}");
};
