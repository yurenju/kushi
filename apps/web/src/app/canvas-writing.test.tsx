// Adding and writing in the text cards (文字卡片) of a canvas (白板) with
// Kushi's own editor, by the real mouse and keys. What a session of writing
// comes to in the document in every case is for writing.test.ts, in Node; the
// editor on a scaled plane is for editor.scaled.test.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { EditorView } from "../editor/view/index.ts";
import { charBox, fontsLoaded, inChromium, lineElements, mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, card, middleOf, openCanvas, pane, vaultWith } from "./canvas-testing.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { canvasSnapshot, rectInClient, settled, toClient } from "./canvas/snapshot.ts";
import {
  addressOf,
  comeBack,
  emulateTouchScreen,
  openCommandPalette,
  paletteRows,
  runInPalette,
  showOnPhone,
  touchTap,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const COPY_PATH = "圖/板（Kushi 衝突 12-10 09.05）.canvas";
const node = (id: string, text: string, x = 0, y = 0, height = 120) =>
  JSON.stringify({ id, type: "text", text, x, y, width: 260, height });
const TEA = `{"id":"茶","type":"file","file":"札記/茶.md","x":0,"y":300,"width":200,"height":120}`;
const boardOf = (...nodes: readonly string[]) => `{"nodes":[${nodes.join(",")}],"edges":[]}`;
const board = (text = "甲的文字") => boardOf(node("甲", text), node("乙", "乙的文字", 400), TEA);

const open = async (
  text = board(),
  place = { x: -200, y: -150, zoom: 1 },
  wrap: (vault: MemoryVault) => MemoryVault = (vault) => vault,
) => {
  const vault = wrap(vaultWith(text, { "札記/茶.md": "茶的內容\n", "札記/別的.md": "別的\n" }));
  const app = await openCanvas(vault, { place });
  return { ...app, file: (path = BOARD_PATH) => vault.textOf(path) };
};

/** The nodes of the canvas file `text`, as it writes them. */
const nodesIn = (text: string | undefined): readonly Record<string, unknown>[] => {
  const file: unknown = JSON.parse(text ?? "{}");
  const nodes = isRecord(file) ? file["nodes"] : undefined;
  return Array.isArray(nodes) ? nodes.filter(isRecord) : [];
};
/** The text of its card `id`; undefined when it has none. */
const textIn = (text: string | undefined, id: string): unknown =>
  nodesIn(text).find((each) => each["id"] === id)?.["text"];

const editor = (): EditorView => paneOnScreen()?.editor() ?? panic("no card is being written in");
const writing = () => canvasSnapshot().writing;
const press = (keys: string) => userEvent.keyboard(keys);
const apple = navigator.platform.startsWith("Mac");
const withCommand = (keys: string) =>
  apple ? `{Meta>}${keys}{/Meta}` : `{Control>}${keys}{/Control}`;
/** `text` typed, a line for each. */
const type = async (text: string) => {
  await press(text.replaceAll("[", "[[").replaceAll("\n", "{Enter}"));
  if (canvasSnapshot().writing !== undefined) await editor().settled();
};
const twice = async (x: number, y: number) => {
  await mouse.doubleClick(x, y);
  await settled();
};
/** Has the card `id` written in, by a double click in its middle. */
const write = async (id: string) => {
  const { x, y } = middleOf(id);
  await twice(x, y);
  expect(writing()?.card).toBe(id);
};
/** Where nothing lies, on the canvas opened as `open` does. */
const EMPTY = { x: 100, y: 220 };
const empty = () => toClient(EMPTY);
const menuItem = (name: string) => page.getByRole("menuitem", { name });

test("a symbol typed over selected text in a card goes on both sides of it", async () => {
  const { file, clock } = await open();
  await write("甲");
  await press(withCommand("a"));
  await type("==");
  expect(editor().text()).toBe("==甲的文字==");
  await press("{Escape}");
  clock.advance(3000);
  await expect.poll(() => textIn(file(), "甲")).toBe("==甲的文字==");
});

describe("a table in a text card", () => {
  const TABLE = "| 項目 | 價格 |\n|---|--:|\n| 茶 | 90 |";

  test("is drawn as one, with a button only while the card is written in", async () => {
    const { file, clock } = await open(boardOf(node("甲", TABLE, 0, 0, 200)));
    const cells = () => document.querySelectorAll<HTMLElement>("[role=cell]");
    await expect
      .poll(() => Array.from(cells(), ({ innerText }) => innerText.trim()))
      .toEqual(["茶", "90"]);
    expect(document.querySelector(".kushi-table-toggle")).toBeNull();
    await write("甲");
    expect(document.querySelector(".kushi-table-toggle")).not.toBeNull();
    const box = (cells()[1] ?? panic("no cell")).getBoundingClientRect();
    await mouse.click(box.right - 14, box.top + box.height / 2);
    await type("0");
    await press("{Escape}");
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe(TABLE.replace("90", "900"));
  });

  test("the first column of a wide one is of the card's colour, written in or not", async () => {
    const row = (cell: string) => `|${` ${cell} |`.repeat(8)}`;
    const wide = [row("很寬的一欄"), row("---"), row("很寬的一格")].join("\n");
    const cards = [node("甲", wide), node("乙", wide, 400).replace("}", ',"color":"1"}')];
    await open(boardOf(...cards));
    const firstCells = () => Array.from(document.querySelectorAll("[role=cell]:first-child"));
    await expect.poll(() => firstCells().length).toBe(2);
    const coloursOf = (cell: Element) => {
      const around = cell.closest(".canvas-card") ?? panic("a cell in no card");
      return [cell, around].map((element) => getComputedStyle(element).backgroundColor);
    };
    const ofCells = new Set<string | undefined>();
    for (const cell of firstCells()) {
      const [ofCell, ofCard] = coloursOf(cell);
      expect(getComputedStyle(cell).position).toBe("sticky");
      expect(ofCell).toBe(ofCard);
      ofCells.add(ofCell);
    }
    expect(ofCells.size).toBe(2);
    await write("甲");
    const [ofCell, ofCard] = coloursOf(
      editor().element.querySelector("[role=cell]") ?? panic("no cell is written in"),
    );
    expect(ofCell).toBe(ofCard);
  });
});

describe("a new card", () => {
  test("by a double click on empty canvas, there, and written in at once", async () => {
    const { file, clock } = await open();
    const { x, y } = empty();
    await twice(x, y);
    expect(writing()).toMatchObject({ isNew: true });
    expect(document.activeElement).toBe(editor().element);
    await type("想到\n- 一件事");
    await press("{Escape}");
    await settled();
    expect(writing()).toBeUndefined();
    const [id] = canvasSnapshot().selected;
    expect(document.activeElement).toBe(document.querySelector(`[data-card="${id}"]`));
    clock.advance(3000);
    await expect.poll(() => nodesIn(file())).toHaveLength(4);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(nodesIn(file())[3]).toEqual({
      id,
      type: "text",
      text: "想到\n- 一件事",
      x: EMPTY.x - 140,
      y: EMPTY.y - 50,
      width: 280,
      height: 100,
    });
    // One step, of adding it and all that was typed.
    await press(withCommand("z"));
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, canRedo: true });
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board());
  });

  test("with nothing written is not kept, whichever way it is left, and leaves no step", async () => {
    const { file, clock } = await open();
    for (const leave of [
      () => press("{Escape}"),
      () => mouse.click(toClient({ x: 350, y: 250 }).x, toClient({ x: 350, y: 250 }).y),
      async () => {
        await type("  字");
        await press("{Backspace}{Escape}");
      },
    ]) {
      const { x, y } = empty();
      await twice(x, y);
      expect(writing()?.isNew).toBe(true);
      await leave();
      await settled();
      expect(writing()).toBeUndefined();
      expect(canvasSnapshot()).toMatchObject({ canUndo: false, selected: [] });
      expect(canvasSnapshot().cards).toHaveLength(3);
    }
    clock.advance(60_000);
    expect(file()).toBe(board());
  });

  test("from the menu on empty canvas, where that was opened", async () => {
    await open();
    const { x, y } = empty();
    const { x: left, y: top } = canvasSnapshot().pane;
    await userEvent.click(pane(), { button: "right", position: { x: x - left, y: y - top } });
    await expect
      .poll(() => canvasSnapshot().menu)
      .toEqual(["加入筆記…", "新增文字卡片", "新增群組"]);
    await userEvent.click(menuItem("新增文字卡片"));
    await settled();
    const { card: id = "" } = writing() ?? {};
    expect(middleOf(id).x).toBeCloseTo(x, 0);
    expect(middleOf(id).y).toBeCloseTo(y, 0);
    expect(document.activeElement).toBe(editor().element);
  });

  test("from 「＋ 加入」, in the middle of what is in sight, the next one beside it", async () => {
    await open(boardOf(TEA));
    const add = page.getByRole("button", { name: "加入" });
    const { pane: at } = canvasSnapshot();
    await userEvent.click(add);
    await userEvent.click(menuItem("新增文字卡片"));
    await settled();
    expect(document.activeElement).toBe(editor().element);
    const first = writing()?.card ?? "";
    // It is on a whole pixel of the canvas.
    expect(Math.abs(middleOf(first).x - at.x - at.width / 2)).toBeLessThan(1);
    expect(Math.abs(middleOf(first).y - at.y - at.height / 2)).toBeLessThan(1);
    await type("一");
    await userEvent.click(add);
    await userEvent.click(menuItem("新增文字卡片"));
    await settled();
    await type("二");
    const second = writing()?.card ?? "";
    expect(second).not.toBe(first);
    expect(middleOf(second).x - middleOf(first).x).toBe(20);
    expect(card(first).name).toBe("一");
  });

  test("without the mouse: from the command palette, then Esc, and Enter to go on", async () => {
    const { file, clock } = await open("{}");
    await expect.element(page.getByText("這個 Canvas 還是空的。")).toBeVisible();
    await openCommandPalette();
    expect(paletteRows().join(" ")).toContain("Canvas：新增文字卡片");
    await press("{Escape}");
    await runInPalette("Canvas：新增文字卡片");
    await expect.poll(() => writing()?.isNew).toBe(true);
    expect(document.querySelector(".canvas-empty")).toBeNull();
    await type("第一句");
    await press("{Escape}{Enter}");
    await settled();
    expect(writing()?.isNew).toBe(false);
    await type("，後面");
    await press("{Escape}");
    clock.advance(3000);
    await expect.poll(() => nodesIn(file())[0]?.["text"]).toBe("第一句，後面");
    // Then the keys are the canvas's again.
    await press("{Delete}");
    expect(canvasSnapshot().cards).toEqual([]);
  });

  test("from far out it is gone to, to be read", async () => {
    await open(board(), { x: -2000, y: -1500, zoom: 0.1 });
    await runInPalette("Canvas：新增文字卡片");
    await settled();
    expect(canvasSnapshot().detail).toBe("content");
    await type("讀得到");
    expect(card(writing()?.card ?? "").name).toBe("讀得到");
  });

  test("not where the canvas is only looked at", async () => {
    await showOnPhone();
    await open();
    const { x, y } = empty();
    await twice(x, y);
    expect(writing()).toBeUndefined();
    await expect.element(page.getByRole("button", { name: "加入" })).not.toBeInTheDocument();
    await write("甲").catch(() => undefined);
    expect(writing()).toBeUndefined();
  });
});

describe("writing in a card", () => {
  test("all of it is one step, saved while it goes on", async () => {
    const { file, clock } = await open();
    await write("甲");
    await press("{End}");
    for (const part of ["一", "二", "三"]) {
      await type(part);
      clock.advance(5000);
      const text = editor().text();
      await expect.poll(() => textIn(file(), "甲")).toBe(text);
      await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
      expect(writing()?.card).toBe("甲");
    }
    // It is no page to write on: what is done on it stays in the top bar.
    expect(document.querySelector("[data-immersed='true']")).toBeNull();
    // What was typed is undone by the editor while it is there, the canvas's step only after.
    await press("{Escape}");
    await settled();
    expect(card("甲").name).toBe("甲的文字一二三");
    await press(withCommand("z"));
    expect(canvasSnapshot().canUndo).toBe(false);
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board());
  });

  test("a press outside ends it, and does what it does", async () => {
    await open();
    await write("甲");
    await type("字");
    const { x, y } = middleOf("乙");
    await mouse.click(x, y);
    await settled();
    expect(writing()).toBeUndefined();
    expect(canvasSnapshot()).toMatchObject({ selected: ["乙"], canUndo: true });
  });

  test("Esc ends it with Shift held too, and closes only the suggestions when they are open", async () => {
    await open();
    await write("甲");
    await type("[[茶");
    await expect.poll(() => writing()?.editor.linkSuggestions).toMatchObject({ open: true });
    await press("{Escape}");
    expect(writing()?.editor.linkSuggestions).toEqual({ open: false });
    await press("{Shift>}{Escape}{/Shift}");
    expect(writing()).toBeUndefined();
    expect(canvasSnapshot().selected).toEqual(["甲"]);
  });

  test("emptied, a card there was stays", async () => {
    const { file, clock } = await open();
    await write("甲");
    await press(`${withCommand("a")}{Delete}{Escape}`);
    await settled();
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("");
    expect(card("甲")).toBeDefined();
  });

  test("the canvas's keys are the editor's: undo, select all, delete, arrows, + and !", async () => {
    await open();
    const { view, cards } = canvasSnapshot();
    await write("甲");
    await press("{End}");
    await type("一二");
    await press(withCommand("z"));
    expect(editor().text()).toBe("甲的文字");
    await press("!+=-");
    expect(editor().text()).toBe("甲的文字!+=-");
    await press(`${withCommand("a")}{ArrowUp}{ArrowLeft}{Delete}`);
    expect(editor().text()).toBe("的文字!+=-");
    const now = canvasSnapshot();
    expect(now.view).toEqual(view);
    expect(now.cards.map(({ rect }) => rect)).toEqual(cards.map(({ rect }) => rect));
    expect(now).toMatchObject({ selected: ["甲"], toolbar: undefined });
  });

  test("dragging in it selects text and moves nothing", async () => {
    await open();
    await write("甲");
    const before = rectInClient("甲");
    const [from, to] = [charBox(editor(), 0, 0), charBox(editor(), 0, 3)];
    const y = from.top + from.height / 2;
    await mouse.drag({ x: from.left + 1, y }, { x: to.left + 1, y });
    await editor().settled();
    expect(editor().state().selection).toEqual({
      anchor: { line: 0, column: 0 },
      focus: { line: 0, column: 3 },
    });
    expect(rectInClient("甲")).toEqual(before);
    expect(canvasSnapshot().gesture).toBe("idle");
    // A press where it has no text is one in it too.
    const { x, y: top, width, height } = before;
    await mouse.click(x + width - 4, top + height - 4);
    await editor().settled();
    expect(editor().state().selection.focus).toEqual({ line: 0, column: 4 });
    // Its border too, which drags nothing.
    await mouse.drag({ x: x + width - 1, y: top + 60 }, { x: x + width + 60, y: top + 60 });
    await settled();
    expect(rectInClient("甲")).toEqual(before);
    await type("。");
    expect(editor().text()).toBe("甲的文字。");
  });

  test.each([0.5, 1, 1.5])("at %f, the caret is where it was double-clicked", async (zoom) => {
    const long = "這張卡片的字多到會換行，雙擊哪裡，游標就在哪裡。\n\n- 一項\n- 兩項";
    await open(boardOf(node("甲", long, 0, 0, 240)), { x: -50, y: -40, zoom });
    await fontsLoaded();
    const drawn = Array.from(
      document.querySelectorAll<HTMLElement>('[data-card="甲"] .kushi-line'),
    );
    const text = document.createTreeWalker(drawn[0] ?? document, NodeFilter.SHOW_TEXT).nextNode();
    const range = document.createRange();
    range.setStart(text ?? document, 18);
    range.setEnd(text ?? document, 19);
    const box = range.getBoundingClientRect();
    const boxes = drawn.map((line) => line.getBoundingClientRect());
    await twice(box.left + 1, box.top + box.height / 2);
    await editor().settled();
    expect(editor().state().selection.focus).toEqual({ line: 0, column: 18 });
    // Nothing moved, and nothing does when it ends.
    const near = (now: readonly DOMRect[]) => {
      for (const [index, { x, y, width, height }] of boxes.entries()) {
        expect(now[index]?.x).toBeCloseTo(x, 1);
        expect(now[index]?.y).toBeCloseTo(y, 1);
        expect(now[index]?.width).toBeCloseTo(width, 1);
        expect(now[index]?.height).toBeCloseTo(height, 1);
      }
    };
    near(lineElements(editor()).map((line) => line.getBoundingClientRect()));
    await press("{Escape}");
    near(
      Array.from(document.querySelectorAll('[data-card="甲"] .kushi-line'), (line) =>
        line.getBoundingClientRect(),
      ),
    );
  });

  test("of all kinds of text, none moves as it starts and as it ends", async () => {
    const all = [
      "# 標題，它後面還有一些字",
      "一段 **粗體**、`code` 和 [[茶|連結]]，中文 and English 混在一起。",
      "> 引言\n> 第二行",
      "> [!note]- 收起來的\n> 看不到的一行",
      "> [!tip] 打開的\n> - [ ] 一件事",
      "```js\nconst long = 'a line that is much longer than the card is wide, and scrolls';\n```",
      "| 一 | 二 |\n| --- | --- |\n| 三 | 四 |",
      "1. 一\n   - [x] 二\n---\n最後",
    ].join("\n\n");
    await open(boardOf(node("甲", all, 0, 0, 1200)), { x: -50, y: -40, zoom: 0.5 });
    const rects = () =>
      Array.from(document.querySelectorAll('[data-card="甲"] .kushi-line'), (line) => {
        const { x, y, width, height } = line.getBoundingClientRect();
        return [x, y, width, height].map((each) => Math.round(each * 10) / 10);
      });
    await fontsLoaded();
    const before = rects();
    // On the last line, which has no source to show.
    const { bottom } = document.querySelector('[data-card="甲"]')?.getBoundingClientRect() ?? {};
    await twice(middleOf("甲").x, (bottom ?? 0) - 12);
    await editor().settled();
    expect(rects()).toEqual(before);
    await press("{Escape}");
    expect(rects()).toEqual(before);
  });

  test("the toolbar and the card's menu offer it", async () => {
    await open();
    const { x, y } = middleOf("甲");
    await mouse.click(x, y);
    await settled();
    expect(canvasSnapshot().toolbar?.buttons).toEqual(["編輯", "從 Canvas 移除"]);
    await userEvent.click(page.getByRole("button", { name: "編輯" }));
    expect(writing()?.card).toBe("甲");
    await type("！");
    expect(editor().text()).toBe("甲的文字！");
    await press("{Escape}");
    await userEvent.click(document.querySelector('[data-card="乙"]') ?? document.body, {
      button: "right",
    });
    await userEvent.click(menuItem("編輯"));
    await settled();
    expect(writing()?.card).toBe("乙");
    expect(document.activeElement).toBe(editor().element);
  });

  test("Tab goes on to the next card, and what was typed is kept", async () => {
    await open();
    await write("甲");
    await press("{End}");
    await type("一");
    await press("{Tab}");
    await expect.poll(writing).toBeUndefined();
    expect(document.activeElement).toBe(document.querySelector('[data-card="乙"]'));
    expect(card("甲").name).toBe("甲的文字一");
  });

  test("a link is opened from it, and what was typed is written", async () => {
    const { router, file } = await open(board("看 [[茶]]"));
    await write("甲");
    await press("{End}");
    await type("。");
    const link = document.querySelector('[data-card="甲"] .kushi-link') ?? panic("no link");
    await userEvent.click(link, { modifiers: ["ControlOrMeta"] });
    await expect.poll(() => addressOf(router)).toBe("/n/札記/茶.md");
    expect(textIn(file(), "甲")).toBe("看 [[茶]]。");
  });
});

describe("moving the canvas while writing", () => {
  const LINES = Array.from({ length: 30 }, (_, index) => `第 ${index + 1} 行`).join("\n");
  const body = () =>
    document.querySelector<HTMLElement>('[data-card="甲"] > .canvas-card-body') ?? panic("none");

  test("the wheel over it scrolls its content, elsewhere the canvas; both go on being written in", async () => {
    await open(board(LINES));
    await write("甲");
    const { view } = canvasSnapshot();
    const { x, y } = middleOf("甲");
    await mouse.wheel(x, y, 0, 100);
    await expect.poll(() => body().scrollTop).toBeGreaterThan(50);
    expect(canvasSnapshot().view).toEqual(view);
    const other = empty();
    await mouse.wheel(other.x, other.y, 0, 40);
    await expect.poll(() => canvasSnapshot().view.y).toBe(view.y + 40);
    await mouse.wheel(other.x, other.y, 0, -40, ["Control"]);
    await expect.poll(() => canvasSnapshot().view.zoom).toBeGreaterThan(1);
    await userEvent.click(page.getByRole("button", { name: "縮小" }));
    await settled();
    expect(document.activeElement).toBe(editor().element);
    expect(writing()?.card).toBe("甲");
  });

  test("where it was scrolled to stays, as it starts and as it ends", async () => {
    await open(board(LINES));
    const { x, y } = middleOf("甲");
    await mouse.click(x, y);
    await mouse.wheel(x, y, 0, 200);
    await expect.poll(() => body().scrollTop).toBe(200);
    await twice(x, y);
    expect(writing()?.card).toBe("甲");
    expect(body().scrollTop).toBe(200);
    await press("{Escape}");
    expect(body().scrollTop).toBe(200);
    expect(body().textContent).toContain("第 30 行");
  });

  test("typed at out of sight, the caret is brought back, in the card and on the canvas", async () => {
    await open(board(LINES));
    await mouse.click(middleOf("甲").x, middleOf("甲").y);
    await press("{Enter}");
    await settled();
    const other = empty();
    await mouse.wheel(other.x, other.y, 0, 3000);
    await mouse.wheel(other.x, other.y, 1500, 0);
    await expect.poll(() => canvasSnapshot().cards.length).toBe(0);
    await type("字");
    await settled();
    const caret = document.querySelector(".kushi-caret")?.getBoundingClientRect();
    const { pane: at } = canvasSnapshot();
    expect(caret?.top).toBeGreaterThanOrEqual(at.y);
    expect(caret?.left).toBeGreaterThanOrEqual(at.x);
    const box = body().getBoundingClientRect();
    expect(caret?.bottom).toBeLessThanOrEqual(box.bottom);
    expect(caret?.top).toBeGreaterThanOrEqual(box.top);
  });

  test("so far out that cards are blocks, it is still an editor", async () => {
    await open();
    await write("甲");
    const other = empty();
    for (let turn = 0; turn < 6; turn += 1) await mouse.wheel(other.x, other.y, 0, 80, ["Control"]);
    await expect.poll(() => canvasSnapshot().detail).toBe("blocks");
    await type("字");
    expect(editor().text()).toContain("字");
    await press("{Escape}");
    expect(writing()).toBeUndefined();
  });

  test("the suggestions go with the text", async () => {
    await open();
    await write("甲");
    await type("[[茶");
    const list = () =>
      document.querySelector(".kushi-link-suggestions")?.getBoundingClientRect() ?? panic("none");
    await expect.poll(() => writing()?.editor.linkSuggestions).toMatchObject({ open: true });
    const before = list();
    const other = empty();
    await mouse.wheel(other.x, other.y, 30, 0);
    await expect.poll(() => list().x).toBeCloseTo(before.x - 30, 0);
  });
});

describe.runIf(inChromium)("composing", () => {
  const compose = (text: string) =>
    cdp().send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  const commit = (text: string) => cdp().send("Input.insertText", { text });
  const writeAtEnd = async () => {
    await write("甲");
    await press("{End}");
    await editor().settled();
  };

  test("Esc calls off only the composition; the next one ends the writing", async () => {
    await open();
    await writeAtEnd();
    await compose("ㄓㄨˋ");
    await cdp().send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Process",
      code: "Escape",
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
    });
    expect(writing()?.editor.composing).toBe(true);
    await compose("");
    await cdp().send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await editor().settled();
    expect(writing()?.card).toBe("甲");
    expect(editor().text()).toBe("甲的文字");
    await press("{Escape}");
    expect(writing()).toBeUndefined();
    expect(canvasSnapshot().canUndo).toBe(false);
  });

  test("into a new card", async () => {
    await open();
    const { x, y } = empty();
    await twice(x, y);
    await compose("ㄓㄨˋ");
    expect(writing()).toMatchObject({ isNew: true, editor: { composing: true } });
    await compose("注音");
    await commit("注音");
    await editor().settled();
    expect(card(writing()?.card ?? "").name).toBe("注音");
  });

  test("a press outside keeps what is composed", async () => {
    await open();
    await writeAtEnd();
    await compose("注音");
    const { x, y } = middleOf("乙");
    await mouse.click(x, y);
    await settled();
    expect(writing()).toBeUndefined();
    expect(card("甲").name).toBe("甲的文字注音");
  });

  test("nothing that happens meanwhile ends it: a save, the wheel, another card changed elsewhere", async () => {
    const { vault, clock, file } = await open();
    await writeAtEnd();
    await type("一");
    await compose("ㄓㄨˋ");
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文字一");
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    const other = empty();
    await mouse.wheel(other.x, other.y, 0, 30);
    vault.writeOutside(BOARD_PATH, (file() ?? "").replace("乙的文字", "乙改了"));
    comeBack();
    await settled();
    expect(writing()?.editor.composing).toBe(true);
    expect(card("乙").name).toBe("乙的文字");
    await compose("注");
    await commit("注");
    await editor().settled();
    // Then the change is looked at: with a word more here, both are kept.
    clock.advance(3000);
    await expect.poll(() => textIn(file(COPY_PATH), "甲")).toBe("甲的文字一注");
    expect(textIn(file(), "乙")).toBe("乙改了");
    await expect.poll(() => card("乙").name).toBe("乙改了");
  });

  test("called off, the change made elsewhere meanwhile is shown", async () => {
    const { vault } = await open();
    await writeAtEnd();
    await compose("ㄓ");
    vault.writeOutside(BOARD_PATH, board("外面改的"));
    comeBack();
    await settled();
    expect(writing()?.editor.composing).toBe(true);
    await compose("");
    await expect.poll(() => editor().text()).toBe("外面改的");
    expect(document.activeElement).toBe(editor().element);
  });
});

describe("while it is written in", () => {
  test("changed elsewhere, with nothing to write: it goes on from what the file has", async () => {
    const { vault, file, clock } = await open();
    await write("甲");
    await press("{End}");
    vault.writeOutside(BOARD_PATH, board("甲的文字改了"));
    comeBack();
    await expect.poll(() => editor().text()).toBe("甲的文字改了");
    expect(document.activeElement).toBe(editor().element);
    expect(editor().state().selection.focus).toEqual({ line: 0, column: 4 });
    await type("，");
    await press("{Escape}");
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文字，改了");
    await press(withCommand("z"));
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board("甲的文字改了"));
  });

  test("another card changed elsewhere: the editor stays as it is", async () => {
    const { vault } = await open();
    await write("甲");
    const { element } = editor();
    vault.writeOutside(BOARD_PATH, board().replace("乙的文字", "乙改了"));
    comeBack();
    await expect.poll(() => card("乙").name).toBe("乙改了");
    expect(editor().element).toBe(element);
  });

  test("changed elsewhere, with something to write: that is all in the copy", async () => {
    const { vault, file, clock } = await open();
    const { x, y } = empty();
    await twice(x, y);
    await type("新的");
    vault.writeOutside(BOARD_PATH, board("外面"));
    clock.advance(3000);
    await expect.poll(() => nodesIn(file(COPY_PATH))[3]?.["text"]).toBe("新的");
    await expect.poll(writing).toBeUndefined();
    expect(file()).toBe(board("外面"));
  });

  test("the card deleted elsewhere: it ends", async () => {
    const { vault } = await open();
    await write("甲");
    vault.writeOutside(BOARD_PATH, boardOf(node("乙", "乙的文字", 400), TEA));
    comeBack();
    await expect.poll(writing).toBeUndefined();
    expect(canvasSnapshot().selected).toEqual([]);
    expect(document.activeElement).toBe(pane().element());
  });

  test("the canvas deleted elsewhere: it asks, and put back all that was typed is there", async () => {
    const { vault, file, clock } = await open();
    await write("甲");
    await press("{End}");
    await type("一");
    vault.deleteOutside(BOARD_PATH);
    clock.advance(3000);
    await expect.element(page.getByRole("button", { name: "存回原處" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "存回原處" }));
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文字一");
  });

  test("the canvas turned into no canvas elsewhere, with nothing to write: it says so", async () => {
    const { vault, file } = await open();
    await write("甲");
    vault.writeOutside(BOARD_PATH, "壞掉了");
    comeBack();
    await expect.element(page.getByText("讀不懂這個 Canvas。")).toBeVisible();
    expect(file()).toBe("壞掉了");
  });

  test("the page hidden, or left: what is typed is written", async () => {
    const { router, file } = await open();
    await write("甲");
    await press("{End}");
    await type("一");
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文字一");
    vi.restoreAllMocks();
    await type("二");
    await router.navigate({ to: "/n/$", params: { _splat: "札記/別的.md" } });
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文字一二");
  });

  test("the window left and come back to: it goes on", async () => {
    await open();
    await write("甲");
    window.dispatchEvent(new Event("blur"));
    await settled();
    expect(writing()?.card).toBe("甲");
  });

  test("a note on the canvas renamed: what was typed is written with its new name", async () => {
    const { vault, file, clock } = await open();
    await write("甲");
    await press("{End}");
    await type("一");
    await userEvent.click(page.getByRole("treeitem", { name: "札記" }));
    await userEvent.click(page.getByRole("treeitem", { name: "茶" }), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /^改名/ }));
    await press(withCommand("a"));
    await press("紅茶.md{Enter}");
    await expect.poll(() => vault.textOf("札記/紅茶.md")).toBe("茶的內容\n");
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文字一");
    expect(file()).toContain("札記/紅茶.md");
  });

  test("grown over the size limit: it goes on, nothing is lost, and cut down it is written", async () => {
    const room = 1_500_000 - new TextEncoder().encode(board()).byteLength;
    const { file, clock } = await open(board().replace("乙的文字", `乙的文字${"a".repeat(room)}`));
    await write("甲");
    await press("{End}");
    await type("bcd");
    clock.advance(3000);
    await expect.element(page.getByText(/超過 1.5 MB 的上限，沒有存進去/)).toBeVisible();
    expect(canvasSnapshot()).toMatchObject({ allowed: "less", unsaved: true });
    expect(editor().text()).toBe("甲的文字bcd");
    expect(document.activeElement).toBe(editor().element);
    await press("{Backspace}{Backspace}{Backspace}{Backspace}");
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("甲的文");
    expect(canvasSnapshot().allowed).toBe("all");
    expect(writing()?.card).toBe("甲");
  });
});

describe("a box in a text card", () => {
  const TODO = "要做的\n- [ ] 買票\n- [x] 訂位";
  const boxOf = (line: number) => {
    const lines = document.querySelectorAll('[data-card="甲"] .kushi-line');
    const mark = lines[line]?.querySelector(".kushi-task-mark") ?? panic("no box");
    const { x, y, width, height } = mark.getBoundingClientRect();
    // The box is at the end of its mark.
    return { x: x + width - 5, y: y + height / 2 };
  };

  test("is ticked by a click, a step of its own, and stays a box: no task, no editing", async () => {
    const { vault, file, clock } = await open(board(TODO));
    await mouse.click(boxOf(1).x, boxOf(1).y);
    await settled();
    expect(canvasSnapshot()).toMatchObject({ selected: [], canUndo: true, writing: undefined });
    await mouse.click(boxOf(2).x, boxOf(2).y);
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("要做的\n- [x] 買票\n- [ ] 訂位");
    expect(vault.textOf(".kushi/tasks.json")).toBeUndefined();
    expect(document.querySelector('[data-card="甲"] .kushi-task-tag')).toBeNull();
    await mouse.click(empty().x, empty().y);
    await press(withCommand("z"));
    clock.advance(3000);
    await expect.poll(() => textIn(file(), "甲")).toBe("要做的\n- [x] 買票\n- [x] 訂位");
  });

  test("dragged from, it moves the card and ticks nothing", async () => {
    await open(board(TODO));
    const from = boxOf(1);
    const before = rectInClient("甲");
    await mouse.drag(from, { x: from.x + 40, y: from.y + 30 });
    await settled();
    expect(rectInClient("甲")).toMatchObject({ x: before.x + 40, y: before.y + 30 });
    const box = document.querySelectorAll('[data-card="甲"] .kushi-line')[1];
    expect(box?.getAttribute("data-task-state")).toBe("open");
  });

  test("while writing too it is ticked, and nothing offers to make it a task", async () => {
    await open(board(TODO));
    await write("甲");
    await mouse.click(boxOf(1).x, boxOf(1).y);
    expect(editor().text()).toBe("要做的\n- [x] 買票\n- [x] 訂位");
    expect(document.querySelector('[data-card="甲"] .kushi-task-tag')).toBeNull();
    await openCommandPalette();
    expect(paletteRows().join(" ")).not.toContain("任務行");
  });

  test.runIf(inChromium)("while writing a finger reaches it from all around the box", async () => {
    await emulateTouchScreen();
    await open(board(TODO));
    await write("甲");
    const { x, y } = boxOf(1);
    await touchTap({ x: x - 25, y: y - 10 });
    await expect.poll(() => editor().text()).toBe("要做的\n- [x] 買票\n- [x] 訂位");
    expect(document.activeElement).toBe(editor().element);
  });

  test("in a note's card it does nothing", async () => {
    const vault = vaultWith(boardOf(TEA), { "札記/茶.md": "- [ ] 泡茶\n" });
    const { clock } = await openCanvas(vault, { place: { x: -200, y: 100, zoom: 1 } });
    clock.advance(1000);
    await expect.poll(() => card("茶").content).toBe("shown");
    const mark = document.querySelector('[data-card="茶"] .kushi-task-mark');
    const { x, y, width, height } = mark?.getBoundingClientRect() ?? panic("no box");
    await mouse.click(x + width - 5, y + height / 2);
    await settled();
    expect(canvasSnapshot()).toMatchObject({ selected: ["茶"], canUndo: false });
    expect(vault.textOf("札記/茶.md")).toBe("- [ ] 泡茶\n");
  });
});
