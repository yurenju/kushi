// Several panes (窗格) side by side, for the tests of them: what each shows, and how one is opened beside.
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { openVaultOf, runInPalette, showFileTreeIn } from "./testing.tsx";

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

/** What the pane at `index` from the left shows of its note's text, line by line; none while it has none. */
export const linesIn = (index: number): (string | null)[] =>
  Array.from(panes()[index]?.querySelectorAll(".kushi-line") ?? [], (line) => line.textContent);

/** The editor in the pane at `index` from the left. */
export const editorAt = (index: number): HTMLElement =>
  panes()[index]?.querySelector<HTMLElement>(".kushi-editor-text") ??
  panic(`no editor in pane ${index}`);

/** The line `line` in the pane at `index` from the left. */
export const lineIn = (index: number, line: number): HTMLElement =>
  editorAt(index).querySelectorAll<HTMLElement>(".kushi-line")[line] ??
  panic(`no line ${line} in pane ${index}`);

/** Clicks in the middle of the line `line` in the pane at `index`: by where it is, as another pane may have the same. */
export const clickLine = async (index: number, line: number) => {
  const element = lineIn(index, line);
  element.scrollIntoView({ block: "nearest", behavior: "instant" });
  const { left, top, width, height } = element.getBoundingClientRect();
  await mouse.click(left + width / 2, top + height / 2);
};

/** Puts the caret at the end of the line `line` in the pane at `index` from the left. */
export const clickAtEnd = async (index: number, line: number) => {
  await clickLine(index, line);
  await userEvent.keyboard("{End}");
};

/** Opens what the pane in use shows in one more pane, and waits until its text is there. */
export const splitRight = async () => {
  const before = panes().length;
  await runInPalette("向右分割");
  await expect.poll(() => panes().length).toBe(before + 1);
  await expect.poll(() => panes().every((_, index) => linesIn(index).length > 0)).toBe(true);
};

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

/** Waits for what must not come, where nothing tells that it would have by now. */
export const forAWhile = () => new Promise((resolve) => setTimeout(resolve, 60));

/** `vault`, its reads, writes and moves of notes held, from `hold` on, until `release`. */
export const withGates = (vault: MemoryVault) => {
  type Gated = "readNote" | "writeNote" | "moveFile";
  const gates = new Map<Gated, PromiseWithResolvers<void>>();
  const waiting: Gated[] = [];
  const all: Gated[] = [];
  const pass = async (what: Gated) => {
    all.push(what);
    const gate = gates.get(what);
    if (gate === undefined) return;
    waiting.push(what);
    await gate.promise;
  };
  const gated: MemoryVault = {
    ...vault,
    readNote: async (...args) => {
      await pass("readNote");
      return vault.readNote(...args);
    },
    writeNote: async (...args) => {
      await pass("writeNote");
      return vault.writeNote(...args);
    },
    moveFile: async (...args) => {
      await pass("moveFile");
      return vault.moveFile(...args);
    },
  };
  return {
    gated,
    hold: (what: Gated) => void gates.set(what, Promise.withResolvers()),
    /** How many of them were held so far. */
    held: (what: Gated) => waiting.filter((each) => each === what).length,
    /** How many there were so far, held or not. */
    asked: (what: Gated) => all.filter((each) => each === what).length,
    release: (what: Gated) => {
      gates.get(what)?.resolve();
      gates.delete(what);
    },
  };
};
