// A canvas (白板) in a pane (窗格) beside a note: the keys and what is pasted
// are for the pane in use alone, and one canvas is open at a time.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mouse } from "../editor/view/testing.ts";
import { card, middleOf, openCanvas, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { clickBeside, editorIn, shown, textIn, treeRow } from "./panes-testing.ts";
import {
  openCommandPalette,
  paletteRows,
  showFileTreeIn,
  showOnComputer,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const node = (id: string, x: number) =>
  `{"id":"${id}","type":"text","text":"${id}","x":${x},"y":0,"width":160,"height":100}`;
const BOARD = `{"nodes":[${node("甲", 0)},${node("乙", 200)}],"edges":[]}`;

/** The canvas in the first pane, the note 茶 beside it, in use; 甲 is selected on the canvas. */
const open = async () => {
  const vault = vaultWith(BOARD, {
    "圖/茶.md": "茶的內容\n",
    "圖/另一張.canvas": `{"nodes":[${node("丙", 0)}],"edges":[]}`,
  });
  showFileTreeIn(vault.name);
  const opened = await openCanvas(vault, { place: { x: -40, y: -200, zoom: 1 } });
  const { x, y } = middleOf("甲");
  await mouse.click(x, y);
  await expect.poll(() => canvasSnapshot().selected).toEqual(["甲"]);
  await clickBeside(treeRow("茶"));
  await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
  await expect.poll(() => textIn("茶")).toBe("茶的內容\n");
  await settled();
  return opened;
};

describe("a canvas beside a note", () => {
  test("pressed, has the keys to itself: none goes to the note written in before", async () => {
    await open();
    await userEvent.click(editorIn("茶"));
    await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}改過");
    await expect.poll(() => textIn("茶")).toContain("改過");
    const before = textIn("茶");
    const { x, y } = middleOf("乙");
    await mouse.click(x, y);
    await expect.poll(shown).toEqual(["「板.canvas」", "茶"]);
    await expect.poll(() => canvasSnapshot().selected).toEqual(["乙"]);
    await userEvent.keyboard("{Escape}再{Backspace}{Enter}");
    await settled();
    expect(textIn("茶")).toBe(before);
  });

  test("does nothing with the keys typed in the note, nor with those typed with nothing focused", async () => {
    await open();
    await userEvent.click(editorIn("茶"));
    await userEvent.keyboard("{Delete}{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
    await expect.poll(() => textIn("茶")).toBe("");
    editorIn("茶").blur();
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard(
      "{Delete}{ControlOrMeta>}a{/ControlOrMeta}{ControlOrMeta>}z{/ControlOrMeta}",
    );
    await settled();
    expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["甲", "乙"]);
    expect(canvasSnapshot().selected).toEqual(["甲"]);
    await openCommandPalette();
    await userEvent.keyboard("Canvas");
    await expect.poll(paletteRows).not.toContain("Canvas：找卡片…");
    await userEvent.keyboard("{Escape}");
  });

  test("clicked on, has the keys and its commands", async () => {
    await open();
    const { x, y } = middleOf("乙");
    await mouse.click(x, y);
    await expect.poll(shown).toEqual(["「板.canvas」", "茶"]);
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => canvasSnapshot().cards.map(({ id }) => id)).toEqual(["甲"]);
    expect(textIn("茶")).toBe("茶的內容\n");
    await openCommandPalette();
    await userEvent.keyboard("Canvas");
    await expect.poll(paletteRows).toContain("Canvas：找卡片…");
  });

  test("another canvas opened from the note's pane takes the place of the one open", async () => {
    await open();
    await clickBeside(treeRow("另一張.canvas"));
    await expect.poll(shown).toEqual(["「另一張.canvas」", "茶"]);
    await expect.poll(() => canvasSnapshot().cards.map(({ id }) => id)).toEqual(["丙"]);
  });

  test("hidden for want of room, is at the same place when it is back", async () => {
    await open();
    const before = canvasSnapshot().view;
    await page.viewport(720, 800);
    await expect.poll(shown).toEqual(["「茶」"]);
    await showOnComputer();
    await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
    await settled();
    expect(canvasSnapshot().view).toEqual(before);
    expect(card("甲").rect.width).toBe(160);
  });
});
