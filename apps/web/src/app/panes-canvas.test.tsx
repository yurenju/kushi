// A canvas (白板) in a pane (窗格) beside a note: the keys and what is pasted
// are for the pane in use alone, and what the canvas shows of the note.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { card, middleOf, openCanvas, paste, screenshot, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, inPane, settled } from "./canvas/snapshot.ts";
import {
  clickBeside,
  editorIn,
  openSideBySide,
  paneOf,
  shown,
  textIn,
  treeRow,
} from "./panes-testing.ts";
import {
  openCommandPalette,
  paletteRows,
  showFileTreeIn,
  showOnComputer,
  unmountApps,
} from "./testing.tsx";
import { filesOf } from "./today-testing.ts";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const node = (id: string, x: number, y = 0) => ({
  id,
  type: "text",
  text: id,
  x,
  y,
  width: 160,
  height: 100,
});
/** The card of the note 茶. */
const NOTE_CARD = { id: "茶", type: "file", file: "圖/茶.md", x: 0, y: 0, width: 300, height: 200 };
const BOARD = [node("甲", 0), node("乙", 200)];

/** The canvas in the first pane, the note 茶 beside it, in use; the first card is selected on the canvas. */
const open = async (nodes: readonly { readonly id: string }[] = BOARD) => {
  const first = nodes[0]?.id ?? panic("no card");
  const vault = vaultWith(
    { nodes, edges: [] },
    {
      "圖/茶.md": "茶的內容\n",
      "圖/另一張.canvas": JSON.stringify({ nodes: [node("丙", 0)] }),
    },
  );
  showFileTreeIn(vault.name);
  const opened = await openCanvas(vault, { place: { x: -40, y: -200, zoom: 1 } });
  const { x, y } = middleOf(first);
  await mouse.click(x, y);
  await expect.poll(() => canvasSnapshot().selected).toEqual([first]);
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

  test("another canvas opens in the note's place, with the first still there", async () => {
    await open();
    await userEvent.click(treeRow("另一張.canvas"));
    await expect.poll(shown).toEqual(["板.canvas", "「另一張.canvas」"]);
    await expect.poll(() => canvasSnapshot().cards.map(({ id }) => id)).toEqual(["丙"]);
    expect(inPane(paneOf("板.canvas"), canvasSnapshot).cards.map(({ id }) => id)).toEqual([
      "甲",
      "乙",
    ]);
  });

  test("Ctrl+Shift and a click on a canvas in the sidebar opens it beside the note", async () => {
    await openSideBySide(["圖/茶.md"], ["圖/茶.md", "圖/空.canvas"]);
    await clickBeside(treeRow("空.canvas"));
    await expect.poll(shown).toEqual(["茶", "「空.canvas」"]);
  });

  test("is as high as its pane", async () => {
    await open();
    const place = paneOf("板.canvas").closest<HTMLElement>(".pane-place") ?? panic("no place");
    place.style.blockSize = "50%";
    await settled();
    const { bottom } = place.getBoundingClientRect();
    expect(paneOf("板.canvas").querySelector(".canvas-pane")?.getBoundingClientRect().bottom).toBe(
      bottom,
    );
    expect(paneOf("板.canvas").scrollHeight).toBe(paneOf("板.canvas").clientHeight);
  });

  test("shows the same as the line between the panes is moved", async () => {
    await open();
    const at = middleOf("乙");
    const { view } = canvasSnapshot();
    await userEvent.click(page.getByRole("separator", { name: "窗格寬度" }));
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowLeft}");
    await settled();
    expect(canvasSnapshot().view).toEqual(view);
    expect(middleOf("乙")).toEqual(at);
  });

  test("a card has what is changed in its note beside, and stays as it was", async () => {
    const { clock } = await open([NOTE_CARD]);
    const body = () => paneOf("板.canvas").querySelector('[data-card="茶"]')?.textContent;
    const before = canvasSnapshot();
    await expect.poll(body).toContain("茶的內容");
    await userEvent.click(editorIn("茶"));
    await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}改過");
    await expect.poll(() => textIn("茶")).toContain("改過");
    clock.advance(1000);
    await expect.poll(body).toContain("改過");
    const { view, selected, cards } = canvasSnapshot();
    expect({ view, selected }).toEqual({ view: before.view, selected: ["茶"] });
    expect(cards.map(({ rect }) => rect)).toEqual(before.cards.map(({ rect }) => rect));
  });

  test("a card's menu opens its note beside, and the canvas stays", async () => {
    await open([NOTE_CARD, node("乙", 0, 250)]);
    await userEvent.click(paneOf("茶").querySelector('[aria-label="關閉這一格"]') ?? panic("no ✕"));
    await expect.poll(shown).toEqual(["「板.canvas」"]);
    const { x, y } = middleOf("茶");
    await mouse.downRight(x, y);
    await mouse.upRight(x, y);
    await expect.poll(() => canvasSnapshot().menu?.slice(0, 2)).toEqual(["打開", "在旁邊打開"]);
    await userEvent.click(page.getByRole("menuitem", { name: "在旁邊打開" }));
    await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
    await expect.poll(() => textIn("茶")).toBe("茶的內容\n");
    expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["茶", "乙"]);
    // A text card has no file to open.
    const at = middleOf("乙");
    await mouse.downRight(at.x, at.y);
    await mouse.upRight(at.x, at.y);
    await expect.poll(() => canvasSnapshot().menu?.[0]).toBe("編輯");
    expect(canvasSnapshot().menu).not.toContain("在旁邊打開");
  });

  test("an image pasted, an arrow and Ctrl+F in the note are not for it, nor the other way round", async () => {
    const { vault } = await open();
    await userEvent.click(editorIn("茶"));
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{ControlOrMeta>}f{/ControlOrMeta}");
    paste(screenshot());
    await settled();
    expect((await filesOf(vault)).filter((path) => path.includes("assets"))).toEqual([]);
    const { cards, selected, view, find } = canvasSnapshot();
    expect(cards.map(({ id }) => id)).toEqual(["甲", "乙"]);
    expect({ selected, view, open: find.open }).toEqual({
      selected: ["甲"],
      view: { x: -40, y: -200, zoom: 1 },
      open: false,
    });
    const text = textIn("茶");
    const at = middleOf("甲");
    await mouse.click(at.x, at.y);
    await userEvent.keyboard("{ArrowRight}{ControlOrMeta>}f{/ControlOrMeta}");
    await expect.poll(() => canvasSnapshot().find.open).toBe(true);
    await userEvent.keyboard("{Escape}");
    paste(screenshot());
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(3);
    expect(textIn("茶")).toBe(text);
  });

  test("with the focus on a button of its top bar, undoes, removes and takes what is pasted", async () => {
    await open();
    const { x, y } = middleOf("甲");
    await mouse.click(x, y);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => canvasSnapshot().canUndo).toBe(true);
    const menu = page.getByRole("button", { name: "這個 Canvas 的選單" });
    const toMenu = async () => {
      await userEvent.click(menu);
      await userEvent.keyboard("{Escape}");
      await expect.element(menu).toHaveFocus();
    };
    await toMenu();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => canvasSnapshot()).toMatchObject({ canUndo: false, canRedo: true });
    expect(canvasSnapshot().selected).toEqual(["甲"]);
    await toMenu();
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => canvasSnapshot().cards.map(({ id }) => id)).toEqual(["乙"]);
    // What is left has the keys: they go on there.
    expect(document.activeElement?.closest(".canvas-page")).not.toBeNull();
    await toMenu();
    expect(paste(screenshot()).defaultPrevented).toBe(true);
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(2);
    expect(textIn("茶")).toBe("茶的內容\n");
    // Open, the menu has its own keys.
    await userEvent.click(menu);
    await userEvent.keyboard("{Delete}");
    await settled();
    expect(canvasSnapshot().cards).toHaveLength(2);
    await userEvent.keyboard("{Escape}");
  });

  test("does nothing with the keys on the buttons of a note's top bar, nor on its own ✕ with the note in use", async () => {
    await open();
    await userEvent.click(editorIn("茶"));
    const buttons = [
      paneOf("茶").querySelector<HTMLElement>('[aria-label="這篇筆記的選單"]'),
      paneOf("板.canvas").querySelector<HTMLElement>('[aria-label="關閉這一格"]'),
    ];
    for (const button of buttons) {
      button?.focus();
      expect(document.activeElement).toBe(button);
      await userEvent.keyboard("{Delete}{Backspace}{ControlOrMeta>}z{/ControlOrMeta}");
      expect(paste(screenshot()).defaultPrevented).toBe(false);
      await settled();
      expect(shown()).toEqual(["板.canvas", "「茶」"]);
    }
    expect(canvasSnapshot()).toMatchObject({ selected: ["甲"], canUndo: false });
    expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["甲", "乙"]);
    expect(textIn("茶")).toBe("茶的內容\n");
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
