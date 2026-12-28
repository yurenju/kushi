import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { childPath } from "@kushi/core/core/vault/index.ts";
import { createNoteContent } from "@kushi/core/editor/core/index.ts";
import { shown, stateShown } from "@kushi/core/editor/core/table-testing.ts";
import { type EditorView, mountEditor, readOnlyNote } from "./index.ts";
import { snapshotOf } from "./snapshot.ts";
import { solidPng } from "./solid-png.ts";
import {
  charBox,
  fakeVault,
  inChromium,
  lineAt,
  lineElements,
  mountForTest,
  mouse,
  ONE_CALL_AT_A_TIME_TIMEOUT_MS,
  unmountAll,
  whileRunning,
  withClipboard,
} from "./testing.ts";

afterEach(unmountAll);

const lines = (...each: string[]) => each.join("\n");

/** Mounts `text`, its selection where `‸` and `«` are (see `stateShown`). */
const mount = (text: string, width?: number): EditorView => {
  const { note, selection } = stateShown(text);
  const view = mountForTest(note.lines.map((line) => line.text + line.ending).join(""));
  // As under a note's name: the button is above its table.
  document.body.style.paddingBlockStart = "40px";
  onTestFinished(() => document.body.removeAttribute("style"));
  if (width !== undefined) {
    const host = view.element.parentElement?.parentElement ?? panic("the editor has no host");
    host.style.inlineSize = `${width}px`;
  }
  view.select(selection);
  return view;
};

const press = async (view: EditorView, keys: string) => {
  await userEvent.keyboard(keys);
  await view.settled();
};

/** The line the caret is on, with `‸` where it is, after each of `times` presses of `key`. */
const walk = async (view: EditorView, signal: AbortSignal, key: string, times: number) => {
  const places: (string | undefined)[] = [];
  for (const _ of whileRunning(signal, times)) {
    await press(view, key);
    places.push(shown(view.state()).split("\n")[view.state().selection.focus.line]);
  }
  return places;
};

const cellsOf = (view: EditorView, line: number): HTMLElement[] =>
  Array.from(lineAt(view, line).querySelectorAll<HTMLElement>(".kushi-cell"));

const cellAt = (view: EditorView, line: number, index: number): HTMLElement =>
  cellsOf(view, line)[index] ?? panic(`no cell ${index} on line ${line}`);

const kinds = (view: EditorView) => snapshotOf(view).lines.map(({ kind }) => kind.kind);

const toggleOf = (view: EditorView, index = 0): HTMLElement =>
  view.element.querySelectorAll<HTMLElement>(".kushi-table > button")[index] ??
  panic(`no button for table ${index}`);

const middle = (box: DOMRect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const withBody = (row: string) => lines("| a | b |", "|---|---|", row);

const TABLE = lines("| 名稱 | 價格 |", "|:--|--:|", "| 甲地 | 100 |", "| 乙地 | 2000 |");

describe("a table in a note", () => {
  test("is drawn as one, its |s and delimiter row not at all", () => {
    const view = mount(lines("‸前", TABLE, "後"));
    expect(kinds(view)).toEqual([
      "body",
      "table-row",
      "table-row",
      "table-row",
      "table-row",
      "body",
    ]);
    expect(lineAt(view, 2).checkVisibility()).toBe(false);
    expect(lineAt(view, 1).innerText.replaceAll(/\s+/g, " ").trim()).toBe("名稱 價格");
    const [first, second] = [1, 3].map((line) => cellAt(view, line, 1).getBoundingClientRect());
    expect(first?.left).toBe(second?.left);
  });

  test("has a bold header, and columns aligned as the delimiter row says", () => {
    const view = mount(lines("‸前", TABLE));
    expect(getComputedStyle(cellAt(view, 1, 0)).fontWeight).toBe("700");
    expect(getComputedStyle(cellAt(view, 3, 0)).fontWeight).not.toBe("700");
    expect(getComputedStyle(cellAt(view, 3, 1)).textAlign).toMatch(/end|right/);
    expect(getComputedStyle(cellAt(view, 3, 0)).fontVariantNumeric).toBe("tabular-nums");
  });

  test("shows every cell of a row that has too few or too many", () => {
    const view = mount(lines("‸前", "| a | b |", "|---|---|", "| 一 |", "| 一 | 二 | 三 |"));
    expect(cellsOf(view, 3)).toHaveLength(2);
    expect(cellsOf(view, 4).map((cell) => cell.innerText.trim())).toEqual(["一", "二", "三"]);
  });

  test("a delimiter row typed by hand is drawn as source until the caret leaves it", async () => {
    const view = mount(lines("| a | b |", "‸", "後"));
    await press(view, "|---|---|");
    expect(kinds(view)).toEqual(["body", "body", "body"]);
    await press(view, "{ArrowDown}");
    expect(kinds(view)).toEqual(["table-row", "table-row", "body"]);
  });

  test("the focused cell alone has the current cell's background", async () => {
    const view = mount(TABLE.replace("甲地", "甲‸地"));
    const current = () =>
      Array.from(view.element.querySelectorAll<HTMLElement>(".kushi-cell"))
        .filter((cell) => getComputedStyle(cell).backgroundColor !== "rgba(0, 0, 0, 0)")
        .map((cell) => cell.innerText.trim());
    expect(current()).toEqual(["甲地"]);
    await press(view, "{Tab}");
    expect(current()).toEqual(["100"]);
    view.element.blur();
    expect(current()).toEqual([]);
  });

  test("a <br> is a line break", () => {
    const view = mount(lines("‸前", "| a |", "|---|", "| 一<br>二 |"));
    const [one, two] = [charBox(view, 3, 2), charBox(view, 3, 7)];
    expect(two.top).toBeGreaterThanOrEqual(one.bottom - 1);
    expect(two.left).toBeCloseTo(one.left, 0);
  });

  test("a note only read has no button", () => {
    const root = document.createElement("div");
    document.body.append(root);
    readOnlyNote(root).show(TABLE);
    expect(root.querySelectorAll(".kushi-cell")).toHaveLength(6);
    expect(root.querySelector("button")).toBeNull();
  });

  test("an editor made read-only hides the button", () => {
    const view = mount(TABLE.replace("甲地", "甲‸地"));
    view.setReadOnly(true);
    expect(toggleOf(view).checkVisibility()).toBe(false);
  });
});

describe("a wide table", () => {
  const wide = lines(
    `|${" 欄位 |".repeat(11)}`,
    `|${"---|".repeat(11)}`,
    `|${" 這一格有很長的說明文字要折行 |".repeat(10)} 尾 |`,
  );

  test("wraps its cells first, no column narrower than its text or 8 characters", () => {
    const view = mount(lines("‸前", wide), 500);
    const fontSize = parseFloat(getComputedStyle(cellAt(view, 1, 0)).fontSize);
    const widths = cellsOf(view, 3).map((cell) => {
      const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(cell);
      const { width } = cell.getBoundingClientRect();
      return (width - parseFloat(paddingInlineStart) - parseFloat(paddingInlineEnd)) / fontSize;
    });
    for (const width of widths.slice(0, 10)) {
      expect(width).toBeGreaterThanOrEqual(8);
      expect(width).toBeLessThan(9);
    }
    expect(cellAt(view, 1, 10).getBoundingClientRect().height).toBeLessThan(fontSize * 3);
    expect(widths[10]).toBeGreaterThanOrEqual(2);
  });

  test("scrolls inside the text column, to where the caret goes", async () => {
    const view = mount(lines("‸前", wide), 500);
    const scroller = view.element.querySelector(".kushi-table-scroll") ?? panic("no scroller");
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    expect(scroller.clientWidth).toBeLessThanOrEqual(view.element.clientWidth);
    expect(view.element.scrollWidth).toBe(view.element.clientWidth);
    await press(view, "{ArrowDown}");
    expect(scroller.scrollLeft).toBe(0);
    await press(view, "{Shift>}{Tab}{/Shift}{Tab>10/}");
    const cell = cellAt(view, 1, 10).getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    expect(cell.left).toBeGreaterThanOrEqual(box.left);
    expect(cell.right).toBeLessThanOrEqual(box.right + 1);
    // Typing leaves it where it is scrolled to.
    const before = scroller.scrollLeft;
    await press(view, "x");
    expect(scroller.scrollLeft).toBeGreaterThanOrEqual(before);
  });

  test("scrolled away from, the caret is not drawn beside the table", async () => {
    const view = mount(wide.replace("欄位 | 欄位", "欄位 | 欄‸位"), 500);
    const scroller = view.element.querySelector(".kushi-table-scroll") ?? panic("no scroller");
    const caret = document.querySelector<HTMLElement>(".kushi-caret") ?? panic("no caret");
    // The browser tells of the selection set above in a task of its own, which shows its cell.
    await new Promise((resolve) =>
      document.addEventListener("selectionchange", resolve, { once: true }),
    );
    expect(caret.hidden).toBe(false);
    scroller.scrollLeft = 400;
    await expect.poll(() => caret.hidden).toBe(true);
  });
});

describe("the first column of a table that scrolls", () => {
  const row = (first: string, cell: string, count = 9) =>
    `| ${first} |${` ${cell} |`.repeat(count)}`;
  const wide = (first = "甲地") =>
    lines(
      row("名稱", "欄位"),
      row("---", "---"),
      row(first, "一二三四五六七八"),
      row("乙地", "九"),
    );
  const scrollerOf = (view: EditorView) =>
    view.element.querySelector<HTMLElement>(".kushi-table-scroll") ?? panic("no scroller");
  const hostOf = (view: EditorView): HTMLElement =>
    view.element.parentElement?.parentElement ?? panic("the editor has no host");
  const boxOf = (element: Element) => element.getBoundingClientRect();
  const drawnCaret = () =>
    document.querySelector<HTMLElement>(".kushi-caret:not([hidden])") ?? panic("no caret is drawn");
  /** Until the browser has laid the table out, and painted it as it stays. */
  const painted = async () => {
    for (const _ of [1, 2, 3]) await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  /** Whether what is seen at the middle of `element` is it. */
  const isSeen = (element: Element): boolean => {
    const { x, y } = middle(boxOf(element));
    return element.contains(document.elementFromPoint(x, y));
  };

  test("stays where it is, over the others", async () => {
    const view = mount(lines("‸前", wide()), 500);
    const scroller = scrollerOf(view);
    scroller.scrollLeft = 170;
    await painted();
    for (const line of [1, 3, 4]) {
      const first = cellAt(view, line, 0);
      expect(boxOf(first).left).toBeCloseTo(boxOf(scroller).left, 0);
      expect(isSeen(first)).toBe(true);
      expect(getComputedStyle(first).backgroundColor).toBe("rgb(237, 235, 231)");
    }
    expect(boxOf(cellAt(view, 3, 1)).left).toBeLessThan(boxOf(scroller).left);
  });

  test("takes a third of what is seen of the table at most", async () => {
    const view = mount(lines("‸前", wide("一個名稱很長很長的地方")), 300);
    await painted();
    const scroller = scrollerOf(view);
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    const { width } = boxOf(cellAt(view, 3, 0));
    expect(width).toBeLessThanOrEqual(scroller.clientWidth / 3 + 0.5);
    expect(width).toBeGreaterThan(scroller.clientWidth / 3 - 2);
  });

  test("is as any other in a table that fits", async () => {
    const long = "一個名稱很長很長很長很長的地方";
    const view = mount(
      lines("‸前", row("名稱", "欄", 1), row("--", "--", 1), row(long, long.repeat(9), 1)),
      300,
    );
    await painted();
    const scroller = scrollerOf(view);
    expect(scroller.scrollWidth).toBe(scroller.clientWidth);
    const first = cellAt(view, 3, 0);
    expect(boxOf(first).width).toBeGreaterThan(scroller.clientWidth / 3 + 5);
    expect(getComputedStyle(first).position).toBe("static");
    expect(getComputedStyle(first).boxShadow).toBe("none");
  });

  test("is not over the cell the caret goes to, from either side", async () => {
    const view = mount(lines(wide(), "後‸"), 500);
    await painted();
    const scroller = scrollerOf(view);
    const isClear = (index: number) => {
      const cell = boxOf(cellAt(view, 3, index));
      expect(cell.left).toBeGreaterThanOrEqual(boxOf(cellAt(view, 3, 0)).right - 1);
      expect(cell.right).toBeLessThanOrEqual(boxOf(scroller).right + 1);
      expect(drawnCaret().getBoundingClientRect().left).toBeGreaterThan(
        boxOf(cellAt(view, 3, 0)).right,
      );
    };
    view.select({ anchor: { line: 3, column: 0 }, focus: { line: 3, column: 0 } });
    await press(view, "{Tab>9/}");
    expect(shown(view.state()).split("\n")[3]).toMatch(/‸ \|$/);
    isClear(9);
    for (const index of [8, 7, 6, 5, 4, 3, 2, 1]) {
      await press(view, "{Shift>}{Tab}{/Shift}");
      isClear(index);
    }
    // In the first column itself there is nothing to scroll for.
    const before = scroller.scrollLeft;
    await press(view, "{Shift>}{Tab}{/Shift}");
    expect(scroller.scrollLeft).toBe(before);
    expect(isSeen(cellAt(view, 3, 0))).toBe(true);
  });

  test("is kept in a row added, whose other cells are scrolled to", async () => {
    const view = mount(lines("前", wide()), 500);
    await painted();
    const last = view.state().note.lines.length - 1;
    const end = view.state().note.lines[last]?.text.length ?? 0;
    view.select({ anchor: { line: last, column: end }, focus: { line: last, column: end } });
    await press(view, "{Tab}");
    await painted();
    const [first, second] = [0, 1].map((index) => cellAt(view, last + 1, index));
    expect(first && isSeen(first)).toBe(true);
    await press(view, "{Tab}");
    expect(second && isSeen(second)).toBe(true);
    expect(boxOf(second ?? panic("no cell")).left).toBeGreaterThanOrEqual(
      boxOf(first ?? panic("no cell")).right - 1,
    );
  });

  test("the caret is not drawn over it when its cell is scrolled under it", async () => {
    const view = mount(lines("前", wide().replace("一二三", "一‸二三")), 500);
    await painted();
    expect(drawnCaret().hidden).toBe(false);
    const scroller = scrollerOf(view);
    scroller.scrollLeft = 40;
    await expect.poll(() => document.querySelector<HTMLElement>(".kushi-caret")?.hidden).toBe(true);
    // The caret is under the column, still inside the scroller.
    const at = document.getSelection()?.getRangeAt(0).getBoundingClientRect().left ?? 0;
    expect(at).toBeGreaterThan(boxOf(scroller).left);
  });

  test("a press on it puts the caret in it, not in what is under it", async () => {
    const view = mount(lines("‸前", wide()), 500);
    scrollerOf(view).scrollLeft = 170;
    await painted();
    const first = boxOf(cellAt(view, 3, 0));
    await mouse.click(first.right - 3, first.top + first.height / 2);
    await view.settled();
    expect(shown(view.state()).split("\n")[3]).toMatch(/^\| 甲地‸ \|/);
  });

  test("typing that makes the table scroll, or fit again, keeps the caret in sight", async () => {
    const text = lines(
      "前",
      row("名稱", "欄位", 3),
      row("--", "--", 3),
      row("甲地地地地", "一二三四五六", 3),
    );
    const view = mount(text.replace(/六 \|$/, "六‸ |"), 455);
    const scroller = scrollerOf(view);
    const isPinned = () => getComputedStyle(cellAt(view, 3, 0)).position === "sticky";
    const inSight = () => {
      const { left } = drawnCaret().getBoundingClientRect();
      expect(left).toBeGreaterThan(boxOf(cellAt(view, 3, 0)).right);
      expect(left).toBeLessThanOrEqual(boxOf(scroller).right);
      const at = document.getSelection()?.getRangeAt(0).getBoundingClientRect().left ?? 0;
      expect(Math.abs(left - at)).toBeLessThan(2);
    };
    await painted();
    const states = [isPinned()];
    for (const key of [
      "七",
      "八",
      "{Backspace}",
      "{Backspace}",
      "{Backspace}",
      "{Backspace}",
      "{Backspace}",
    ]) {
      await press(view, key);
      await painted();
      inSight();
      states.push(isPinned());
    }
    expect(new Set(states)).toEqual(new Set([true, false]));
    expect(states.at(-1)).toBe(false);
  });

  test("goes by the width there is", async () => {
    const view = mount(
      lines("‸前", row("名稱", "欄位", 4), row("--", "--", 4), row("甲地", "一二三四五", 4)),
      700,
    );
    await painted();
    const position = () => getComputedStyle(cellAt(view, 3, 0)).position;
    expect(position()).toBe("static");
    const host = hostOf(view);
    host.style.inlineSize = "300px";
    await expect.poll(position).toBe("sticky");
    host.style.inlineSize = "700px";
    await expect.poll(position).toBe("static");
  });

  test("measuring it is no error of the browser's", async () => {
    const errors: string[] = [];
    const onError = ({ message }: ErrorEvent) => errors.push(message);
    window.addEventListener("error", onError);
    onTestFinished(() => window.removeEventListener("error", onError));
    const view = mount(lines("‸前", wide("一個名稱很長很長的地方")), 700);
    await painted();
    const host = hostOf(view);
    for (const width of [300, 500, 280, 900, 300]) {
      host.style.inlineSize = `${width}px`;
      await painted();
    }
    expect(errors).toEqual([]);
  });

  test("measuring it again leaves a page scrolled to its end there", async () => {
    // Every row takes a line more in the narrow first column.
    const text = lines(
      row("名稱", "欄位欄位"),
      row("--", "--"),
      ...Array.from({ length: 12 }, () => row("一二三四五六七", "欄位欄位")),
    );
    const view = mount(lines("‸前", text), 300);
    document.body.style.paddingBlockStart = "2000px";
    await painted();
    expect(getComputedStyle(cellAt(view, 3, 0)).position).toBe("sticky");
    window.scrollTo(0, 1e6);
    await painted();
    const before = window.scrollY;
    expect(before).toBeGreaterThan(0);
    hostOf(view).style.inlineSize = "301px";
    await painted();
    expect(Math.abs(window.scrollY - before)).toBeLessThan(2);
    window.scrollTo(0, 0);
  });

  test("the caret in it is drawn over it", async () => {
    const view = mount(wide("甲‸地"), 500);
    await painted();
    expect(getComputedStyle(cellAt(view, 2, 0)).position).toBe("sticky");
    const caret = drawnCaret();
    // What is hit is what is drawn on top, once the caret can be.
    caret.style.pointerEvents = "auto";
    const { x, y } = middle(boxOf(caret));
    expect(document.elementFromPoint(x, y)).toBe(caret);
  });

  test("one that fits only with a narrow first column has it, until it fits without", async () => {
    // The second column keeps the table as large while the first one is typed in.
    const text = lines(
      "前",
      row("名稱", "欄位", 1),
      row("--", "--", 1),
      row("一二三四五六七八‸", "一二三四五六七八".repeat(4), 1),
    );
    const view = mount(text, 270);
    await painted();
    const look = () =>
      view.element.querySelector(".kushi-table")?.getAttribute("data-first-column") ?? "";
    const scroller = scrollerOf(view);
    expect(look()).toBe("narrow");
    expect(scroller.scrollWidth).toBe(scroller.clientWidth);
    expect(getComputedStyle(cellAt(view, 3, 0)).position).toBe("static");
    await press(view, "{Backspace>3/}");
    await painted();
    expect(look()).toBe("");
  });

  test("is in a note only read too, with nothing left to follow after", async () => {
    const root = document.createElement("div");
    root.style.inlineSize = "300px";
    document.body.append(root);
    onTestFinished(() => root.remove());
    const drawn = readOnlyNote(root);
    drawn.show(wide());
    const first = () => root.querySelector(".kushi-cell") ?? panic("no cell");
    expect(getComputedStyle(first()).position).toBe("sticky");
    drawn.show(wide().replace("甲地", "丙地"));
    expect(getComputedStyle(first()).position).toBe("sticky");
    drawn.destroy();
  });

  test("is not kept in place in the table's source", async () => {
    const view = mount(lines("‸前", wide()), 400);
    await painted();
    toggleOf(view).click();
    await painted();
    expect(view.element.querySelector(".kushi-cell")).toBeNull();
    toggleOf(view).click();
    await painted();
    expect(getComputedStyle(cellAt(view, 3, 0)).position).toBe("sticky");
  });
});

describe.runIf(inChromium)("a table's elements", () => {
  test("a wide one is all on the paper when printed", async () => {
    const wide = (cell: string) => `|${` ${cell} |`.repeat(12)}`;
    const view = mount(lines("‸前", wide("很寬的一格文字"), wide("---"), wide("很寬的一格")), 500);
    const scroller = view.element.querySelector(".kushi-table-scroll") ?? panic("no scroller");
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    await cdp().send("Emulation.setEmulatedMedia", { media: "print" });
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { media: "" });
    });
    expect(scroller.scrollWidth).toBe(scroller.clientWidth);
    expect(getComputedStyle(cellAt(view, 3, 0)).position).toBe("static");
  });

  test("the ones a line had before are let go of as it is typed in", async () => {
    const nodes = async () => {
      await cdp().send("HeapProfiler.collectGarbage");
      return (await cdp().send("Memory.getDOMCounters")).nodes;
    };
    const view = mount(withBody("| 一‸ | 二 |"));
    await press(view, "x");
    const before = await nodes();
    await press(view, "x".repeat(60));
    expect((await nodes()) - before).toBeLessThan(200);
  });
});

describe("typing in a cell", () => {
  test("goes in that cell, a | as \\|", async () => {
    const view = mount(TABLE.replace("甲地", "甲地‸"));
    await press(view, "|x");
    expect(view.text()).toBe(TABLE.replace("甲地", "甲地\\|x"));
    expect(cellAt(view, 2, 0).innerText.trim()).toBe("甲地|x");
  });

  test("spaces show as they are typed", async () => {
    const view = mount(TABLE.replace("甲地", "甲地‸"));
    const before = charBox(view, 2, 3).right;
    await press(view, " ");
    const caret = document.querySelector(".kushi-caret") ?? panic("no caret");
    expect(caret.getBoundingClientRect().left).toBeGreaterThan(before + 1);
    await press(view, "x");
    expect(view.text()).toBe(TABLE.replace("甲地", "甲地 x"));
  });

  test("works in an empty cell and one the row does not have", async () => {
    const view = mount(lines("| a | b |", "|---|---|", "| ‸ |"));
    await press(view, "一");
    await press(view, "{Tab}二");
    expect(view.text()).toBe(lines("| a | b |", "|---|---|", "| 一 | 二 |"));
  });

  test("bold shows its ** while the caret touches it", async () => {
    const view = mount(lines("| **粗**字‸ |", "|---|"));
    const marks = () => snapshotOf(view).lines[0]?.inlineMarks.map(({ expanded }) => expanded);
    expect(marks()).toEqual([false, false]);
    await press(view, "{ArrowLeft}");
    expect(marks()).toEqual([true, true]);
    await press(view, "x");
    expect(view.text()).toBe(lines("| **粗**x字 |", "|---|"));
  });

  test("changes its line alone in a file with CRLF", async () => {
    const view = mountForTest("| a |\r\n|---|\r\n| 一 |\r\n");
    view.select(stateShown(lines("| a |", "|---|", "| 一‸ |")).selection);
    await press(view, "二");
    expect(view.text()).toBe("| a |\r\n|---|\r\n| 一二 |\r\n");
  });

  test("Enter, Tab, Backspace and Delete never split a row or join it", async () => {
    const view = mount(lines("前", "| ‸a | b |", "|---|---|", "| 1 | 2 |", "後"));
    const text = view.text();
    await press(view, "{Backspace}{Enter}{Backspace}{Shift>}{Tab}{/Shift}{Tab}");
    expect(view.text()).toBe(lines("前", "| a | b |", "|---|---|", "|  | 2 |", "後"));
    await press(view, "{ControlOrMeta>}z{/ControlOrMeta}{Delete}{Tab}{Delete}");
    expect(view.text()).toBe(text);
    expect(document.activeElement).toBe(view.element);
  });

  test("deleting by words stays in the cell", async () => {
    const view = mount(lines("| one | two‸ |", "|---|---|"));
    await press(view, "{ControlOrMeta>}{Backspace>3/}{/ControlOrMeta}");
    expect(view.text()).toBe(lines("| one |  |", "|---|---|"));
  });

  test("each edit is one step to undo, the table staying one", async () => {
    const view = mount(TABLE.replace("甲地", "甲地‸"));
    await press(view, "xy{ControlOrMeta>}z{/ControlOrMeta}");
    expect(view.text()).toBe(TABLE);
    expect(kinds(view)).toEqual(Array(4).fill("table-row"));
  });
});

describe("rows and tables from the keyboard", () => {
  test("a header and Enter make a table, filled with Tab and Enter, left with Enter", async () => {
    const view = mount("‸");
    await press(view, "| 名稱 | 價格 |{Enter}");
    expect(kinds(view)).toEqual(Array(3).fill("table-row"));
    await press(view, "甲地{Tab}100{Tab}乙地{Enter}丙地{Tab}300{Enter}{Enter}後文");
    expect(view.text()).toBe(
      lines(
        "| 名稱 | 價格 |",
        "| --- | --- |",
        "| 甲地 | 100 |",
        "| 乙地 |  |",
        "| 丙地 | 300 |",
        "後文",
      ),
    );
    expect(kinds(view)).toEqual([...Array<string>(5).fill("table-row"), "body"]);
  });

  test("a row added is one of the same table, its columns under the others", async () => {
    const view = mount(lines("前", "| a | b |", "|--:|---|", "| 1 | 2‸ |", "後"));
    await press(view, "{Tab}x");
    expect(view.element.querySelectorAll(".kushi-table")).toHaveLength(1);
    const [above, added] = [3, 4].map((line) => cellAt(view, line, 0).getBoundingClientRect());
    expect(added?.left).toBe(above?.left);
    expect(added?.right).toBe(above?.right);
    expect(added?.top).toBeCloseTo(above?.bottom ?? 0, 0);
  });

  test("Backspace in an empty row takes it away", async () => {
    const view = mount(lines("| a | b |", "|---|---|", "| 1 | 2 |", "| ‸ |  |", "後"));
    await press(view, "{Backspace}");
    expect(shown(view.state())).toBe(lines("| a | b |", "|---|---|", "| 1‸ | 2 |", "後"));
  });

  test("Shift+Enter goes on in the cell on a line below", async () => {
    const view = mount(lines("| a |", "|---|", "| 一‸ |"));
    const before = view.element.querySelector(".kushi-table")?.getBoundingClientRect().height ?? 0;
    await press(view, "{Shift>}{Enter}{/Shift}");
    // Already taller, for the caret to be on the new line.
    const after = view.element.querySelector(".kushi-table")?.getBoundingClientRect().height ?? 0;
    expect(after).toBeGreaterThan(before + 15);
    await press(view, "二");
    expect(view.text()).toBe(lines("| a |", "|---|", "| 一<br>二 |"));
    expect(charBox(view, 2, 7).top).toBeGreaterThanOrEqual(charBox(view, 2, 2).bottom - 1);
  });

  test("each key is one step to undo", async () => {
    const view = mount("| a |‸");
    const states = [shown(view.state())];
    for (const keys of ["{Enter}", "{Tab}", "{Shift>}{Enter}{/Shift}", "{Enter}", "{Backspace}"]) {
      await press(view, keys);
      states.push(shown(view.state()));
    }
    expect(states.at(-2)).toBe(lines("| a |", "| --- |", "|  |", "| <br> |", "| ‸ |"));
    for (const state of states.slice(0, -1).toReversed()) {
      await press(view, "{ControlOrMeta>}z{/ControlOrMeta}");
      expect(shown(view.state())).toBe(state);
    }
  });

  test("in its source, Enter and Tab are as in other text", async () => {
    const view = mount(TABLE.replace("2000 |", "2000 |‸"));
    toggleOf(view).click();
    await view.settled();
    view.select(stateShown(TABLE.replace("2000 |", "2000 |‸")).selection);
    await press(view, "{Enter}");
    expect(view.text()).toBe(`${TABLE}\n`);
  });
});

describe("links and images in a cell", () => {
  test("a link opens with Ctrl/Cmd+click, and shows its source with the caret in it", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    onTestFinished(() => open.mockRestore());
    const view = mount(lines("‸前", "| a |", "|---|", "| [官網](https://example.com/) |"));
    const link = cellAt(view, 3, 0).querySelector(".kushi-link-text") ?? panic("no link");
    await userEvent.click(link, { modifiers: ["ControlOrMeta"] });
    await view.settled();
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    expect(view.state().selection.focus.line).toBe(0);
    await userEvent.click(link);
    await view.settled();
    expect(cellAt(view, 3, 0).innerText.trim()).toBe("[官網](https://example.com/)");
  });

  test("[[ suggests notes, and the one taken goes in the cell", async () => {
    const { linkFiles } = fakeVault({ "札記/茶.md": new Uint8Array() });
    const view = mountForTest("前\n| a | b |\n|---|---|\n|  | 二 |", { linkFiles });
    view.select({ anchor: { line: 3, column: 2 }, focus: { line: 3, column: 2 } });
    view.focus();
    await userEvent.keyboard("[[[[茶");
    await expect.poll(() => snapshotOf(view).linkSuggestions.open).toBe(true);
    await userEvent.keyboard("{Enter}");
    await view.settled();
    expect(view.text().split("\n")[3]).toBe("| [[茶]] | 二 |");
  });

  test("an embedded image is drawn in its cell", async () => {
    const vault = fakeVault({ "a.png": solidPng(40, 30, [0x8a, 0x6a, 0x4a]) });
    const view = mountForTest("前\n| a | b |\n|---|---|\n| ![[a.png]] | 二 |", {
      linkFiles: vault.linkFiles,
      images: {
        files: vault.linkFiles,
        notePath: childPath(undefined, "筆記.md"),
        read: vault.readImage,
      },
    });
    await expect
      .poll(() => cellAt(view, 3, 0).querySelector("img")?.getBoundingClientRect().width)
      .toBe(40);
    expect(cellAt(view, 3, 1).querySelector("img")).toBeNull();
  });
});

describe("the arrow keys in a table", () => {
  const NOTE = lines("前文", "| a | **b** |", "|---|---|", "| 一<br>二 |  |", "| 三 |", "後文");

  test(
    "ArrowRight and ArrowLeft stop once at each place, cell by cell",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ signal }) => {
      const view = mount(NOTE.replace("前文", "前文‸"));
      const forward = [
        "| ‸a | **b** |",
        "| a‸ | **b** |",
        "| a | ‸**b** |",
        "| a | *‸*b** |",
        "| a | **‸b** |",
        "| a | **b‸** |",
        "| a | **b*‸* |",
        "| a | **b**‸ |",
        "| ‸一<br>二 |  |",
        "| 一‸<br>二 |  |",
        "| 一<br>‸二 |  |",
        "| 一<br>二‸ |  |",
        "| 一<br>二 | ‸ |",
        "| ‸三 |",
        "| 三‸ |",
        "| 三 |+1‸",
        "‸後文",
      ];
      expect(await walk(view, signal, "{ArrowRight}", forward.length)).toEqual(forward);
      const backward = [...forward.slice(0, -1).toReversed(), "前文‸"];
      expect(await walk(view, signal, "{ArrowLeft}", backward.length)).toEqual(backward);
    },
  );

  test(
    "ArrowDown and ArrowUp go through a cell's rows, then down the column, then out",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ signal }) => {
      const view = mount(NOTE.replace("前文", "‸前文"));
      const down = ["| ‸a | **b** |", "| ‸一<br>二 |  |", "| 一<br>‸二 |  |", "| ‸三 |", "‸後文"];
      expect(await walk(view, signal, "{ArrowDown}", 5)).toEqual(down);
      expect(await walk(view, signal, "{ArrowUp}", 5)).toEqual([
        ...down.slice(0, -1).toReversed(),
        "‸前文",
      ]);
    },
  );

  test("the second column is kept to, through empty cells", async ({ signal }) => {
    const view = mount(NOTE.replace("**b**", "**b‸**"));
    expect(await walk(view, signal, "{ArrowDown}", 2)).toEqual(["| 一<br>二 | ‸ |", "| 三 |+1‸"]);
    expect((await walk(view, signal, "{ArrowUp}", 2)).at(-1)).toContain("‸");
    expect(view.state().selection.focus.line).toBe(1);
    expect(view.state().selection.focus.column).toBeGreaterThan(5);
  });

  test("a column is kept to no longer once another key moved the caret", async () => {
    const view = mount(lines("| a |", "|---|", "| 一二三四五六‸ |", "| 七 |", "| 八九十百千萬 |"));
    await press(view, "{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowDown}");
    expect(shown(view.state()).split("\n")[4]).toBe("| 八‸九十百千萬 |");
  });

  test("from outside, the nearest column is entered", async () => {
    const view = mount(lines("前‸", "| 一二三四五六 | b |", "|---|---|", "後"));
    const { left } = cellAt(view, 1, 1).getBoundingClientRect();
    await press(view, "很長的一段字，比第一欄還要長{ArrowDown}");
    const box = document.querySelector(".kushi-caret")?.getBoundingClientRect();
    expect(box?.left).toBeGreaterThan(left);
    expect(view.state().selection.focus.line).toBe(1);
  });

  test("with Shift they extend the selection, cell by cell", async () => {
    const view = mount(lines("| ‸a | b |", "|---|---|", "| 一 | 二 |", "後"));
    await press(view, "{Shift>}{ArrowDown}{ArrowRight}{/Shift}");
    expect(view.state().selection).toEqual({
      anchor: { line: 0, column: 2 },
      focus: { line: 2, column: 3 },
    });
  });

  test("Home and End stay in the cell", async () => {
    const view = mount(lines("| 一二 | 三‸四 |", "|---|---|"));
    await press(view, "{Home}");
    expect(shown(view.state())).toBe(lines("| 一二 | ‸三四 |", "|---|---|"));
    await press(view, "{End}");
    expect(shown(view.state())).toBe(lines("| 一二 | 三四‸ |", "|---|---|"));
  });
});

describe("the mouse in a table", () => {
  test("a click puts the caret in the cell, an empty one too", async () => {
    const view = mount(lines("‸前", "| a | b |", "|---|---|", "| 一二 |  |"));
    const box = charBox(view, 3, 3);
    await mouse.click(box.right - 2, box.top + box.height / 2);
    await view.settled();
    expect(shown(view.state()).split("\n")[3]).toBe("| 一二‸ |  |");
    const { x, y } = middle(cellAt(view, 3, 1).getBoundingClientRect());
    await mouse.click(x, y);
    await view.settled();
    expect(shown(view.state()).split("\n")[3]).toBe("| 一二 | ‸ |");
    await press(view, "x");
    expect(view.text()).toContain("| 一二 | x |");
  });

  test("a click in a cell's padding puts it at the cell's text", async () => {
    const view = mount(lines("‸前", TABLE));
    const box = cellAt(view, 3, 1).getBoundingClientRect();
    await mouse.click(box.left + 2, box.top + 2);
    await view.settled();
    const { line, column } = view.state().selection.focus;
    expect(line).toBe(3);
    expect(column).toBeGreaterThanOrEqual(7);
    expect(column).toBeLessThanOrEqual(10);
  });

  test("a drag selects across cells; deleting clears them, and copying gives Markdown", async () => {
    const view = mount(lines("‸前", TABLE, "後"));
    const from = charBox(view, 3, 2);
    const to = charBox(view, 4, 10);
    await mouse.drag(
      { x: from.left + 1, y: from.top + from.height / 2 },
      { x: to.right - 1, y: to.top + to.height / 2 },
    );
    await view.settled();
    await withClipboard(async () => {
      await userEvent.copy();
      await press(view, "{Backspace}");
      expect(view.text()).toBe(
        lines("前", "| 名稱 | 價格 |", "|:--|--:|", "|  |  |", "|  |  |", "後"),
      );
      await press(view, "{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}");
      await userEvent.paste();
      await view.settled();
      expect(view.text()).toMatch(/後\n\| 甲地 \| 100 \|\n\| 乙地 \| 2000 \|$/);
    });
  });

  test("a selection of all of the note deletes the table with the rest", async () => {
    const view = mount(lines("‸前", TABLE, "後"));
    await press(view, "{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
    expect(view.text()).toBe("");
  });
});

describe("switching a table to its source", () => {
  test("shows that table as written, the other as it was, and does not change the note", async () => {
    const view = mount(lines("‸前", TABLE, "", TABLE));
    const history = view.text();
    await mouse.move(...pointIn(cellAt(view, 1, 0)));
    await userEvent.click(toggleOf(view));
    await view.settled();
    expect(kinds(view).slice(1, 5)).toEqual(Array(4).fill("body"));
    expect(kinds(view).slice(6)).toEqual(Array(4).fill("table-row"));
    expect(toggleOf(view).textContent).toBe("表格");
    expect(toggleOf(view, 1).textContent).toBe("原始碼");
    await press(view, "{ControlOrMeta>}z{/ControlOrMeta}");
    expect(view.text()).toBe(history);
    expect(kinds(view)[1]).toBe("body");
    await userEvent.click(toggleOf(view));
    await view.settled();
    expect(kinds(view)[1]).toBe("table-row");
  });

  const pointIn = (element: Element): [number, number] => {
    const { x, y } = middle(element.getBoundingClientRect());
    return [x, y];
  };

  test("keeps the focus and the caret, and a column can be added there", async () => {
    const view = mount(lines("| a |", "|---|", "| 一‸ |"));
    await userEvent.click(toggleOf(view));
    expect(document.activeElement).toBe(view.element);
    await press(view, "{End} 二 |{ArrowUp}{End}---|{ArrowUp}{End} b |");
    expect(view.text()).toBe(lines("| a | b |", "|---|---|", "| 一 | 二 |"));
    expect(kinds(view)).toEqual(Array(3).fill("body"));
    await userEvent.click(toggleOf(view));
    await view.settled();
    expect(cellsOf(view, 2)).toHaveLength(2);
  });

  test("back from a caret on the delimiter row, the caret is in the header", async () => {
    const view = mount(lines("| a‸ |", "|---|", "| 一 |"));
    await userEvent.click(toggleOf(view));
    await press(view, "{ArrowDown}");
    expect(view.state().selection.focus.line).toBe(1);
    await userEvent.click(toggleOf(view));
    await view.settled();
    expect(shown(view.state())).toBe(lines("| a‸ |", "|---|", "| 一 |"));
  });

  test("source that is no table for the moment keeps its text, and is source again after", async () => {
    const view = mount(lines("| a‸ |", "|---|", "| 一 |"));
    await userEvent.click(toggleOf(view));
    await press(view, "{ArrowDown}{Home}{Delete}");
    expect(lineElements(view).map((line) => line.textContent)).toEqual(["| a |", "---|", "| 一 |"]);
    await press(view, "|");
    expect(kinds(view)).toEqual(["body", "body", "body"]);
    expect(toggleOf(view).textContent).toBe("表格");
  });

  test("the button is drawn over the table or with the caret in it, and works from the keyboard", async () => {
    const view = mount(lines("‸前", TABLE));
    const opacity = () => Number(getComputedStyle(toggleOf(view)).opacity);
    await mouse.move(1, 1);
    await expect.poll(opacity).toBe(0);
    await mouse.move(...pointIn(cellAt(view, 3, 1)));
    await expect.poll(opacity).toBe(1);
    await mouse.move(1, 1);
    await expect.poll(opacity).toBe(0);
    await press(view, "{ArrowDown}");
    await expect.poll(opacity).toBe(1);
    await press(view, "{ArrowUp}{Tab}");
    expect(document.activeElement).toBe(toggleOf(view));
    await userEvent.keyboard("{Enter}");
    expect(kinds(view)[1]).toBe("body");
    expect(document.activeElement).toBe(toggleOf(view));
    await userEvent.keyboard("{Enter}");
    expect(kinds(view)[1]).toBe("table-row");
  });

  test("is for one view alone", async () => {
    const content = createNoteContent(TABLE);
    const hosts = [0, 1].map(() => document.body.appendChild(document.createElement("div")));
    const views = hosts.map((host) => mountEditor(host, content));
    document.body.style.paddingBlockStart = "40px";
    onTestFinished(() => document.body.removeAttribute("style"));
    const [first, second] = views;
    if (first === undefined || second === undefined) panic("no two views");
    await mouse.move(...pointIn(cellAt(first, 0, 0)));
    await userEvent.click(toggleOf(first));
    expect(kinds(first)[0]).toBe("body");
    expect(kinds(second)[0]).toBe("table-row");
    for (const view of views) view.destroy();
  });
});

describe("a table in a quote or a callout", () => {
  const quoted = (text: string, marks = "> ") => text.replaceAll(/^/gm, marks);
  const callout = lines("> [!info]- 標題", "> 前文", quoted(TABLE), "> 後文");
  const boxOf = (element: Element) => element.getBoundingClientRect();
  const tableOf = (view: EditorView, index = 0) =>
    view.element.querySelectorAll<HTMLElement>(".kushi-table")[index] ?? panic(`no table ${index}`);
  const unfold = async (view: EditorView) => {
    await userEvent.click(
      view.element.querySelector(".kushi-callout-toggle") ?? panic("no toggle"),
    );
    await view.settled();
  };
  const isShown = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true });

  test("is drawn as one where the quote's text is, without its >s", async () => {
    const view = mount(lines("‸首", callout, "", quoted(TABLE, "> > ")));
    await unfold(view);
    expect(kinds(view).slice(3, 7)).toEqual(Array(4).fill("table-row"));
    expect(kinds(view).slice(9)).toEqual(Array(4).fill("table-row"));
    expect(lineAt(view, 3).innerText.replaceAll(/\s+/g, " ").trim()).toBe("名稱 價格");
    expect(tableOf(view).closest(".kushi-callout")).not.toBeNull();
    const text = charBox(view, 2, 2);
    expect(boxOf(tableOf(view)).left).toBeCloseTo(text.left, 0);
    expect(boxOf(tableOf(view, 1)).left - boxOf(lineAt(view, 0)).left).toBeCloseTo(48, 0);
    const color = getComputedStyle(lineAt(view, 2)).color;
    expect(getComputedStyle(cellAt(view, 5, 0)).color).toBe(color);
  });

  test("folds with its callout, and stays a table while the title shows its source", async () => {
    const view = mount(lines("‸首", callout));
    expect(isShown(tableOf(view))).toBe(false);
    await unfold(view);
    expect(isShown(tableOf(view))).toBe(true);
    await press(view, "{ArrowDown}");
    expect(snapshotOf(view).lines[1]?.showsCalloutSource).toBe(true);
    expect(kinds(view).slice(3, 7)).toEqual(Array(4).fill("table-row"));
  });

  test("a first column that stays in place has the callout's background", async () => {
    const wide = lines(
      `|${" 欄位 |".repeat(10)}`,
      `|${"---|".repeat(10)}`,
      `|${" 一二三四五六七八 |".repeat(10)}`,
    );
    const view = mount(
      lines("‸首", "> [!info] 外", quoted(wide), "> > [!info] 內", quoted(wide, "> > ")),
      500,
    );
    const first = (line: number) => cellAt(view, line, 0);
    await expect.poll(() => getComputedStyle(first(4)).position).toBe("sticky");
    await expect.poll(() => getComputedStyle(first(8)).position).toBe("sticky");
    for (const line of [4, 8]) {
      const around = first(line).closest(".kushi-callout") ?? panic("in no callout");
      expect(getComputedStyle(first(line)).backgroundColor).toBe(
        getComputedStyle(around, "::before").backgroundColor,
      );
      const scroller = first(line).closest(".kushi-table-scroll") ?? panic("no scroller");
      expect(boxOf(scroller).right).toBeLessThanOrEqual(boxOf(around).right - 11);
      scroller.scrollLeft = 200;
      expect(boxOf(first(line)).left).toBeCloseTo(boxOf(scroller).left, 0);
    }
    // Each the other of the two backgrounds.
    const colors = [4, 8].map((line) => getComputedStyle(first(line)).backgroundColor);
    expect(new Set(colors).size).toBe(2);
  });

  test("ArrowDown and ArrowUp go through it from the title and back", async ({ signal }) => {
    const view = mount(lines("> [!info] 標‸題", "> | a |", "> |---|", "> | 一 |", "> 後文"));
    const down = await walk(view, signal, "{ArrowDown}", 3);
    expect(down.slice(0, 2)).toEqual([
      expect.stringMatching(/^> \| ‸?a‸? \|$/),
      expect.stringMatching(/^> \| ‸?一‸? \|$/),
    ]);
    expect(down[2]).toMatch(/^> .*‸/);
    const up = await walk(view, signal, "{ArrowUp}", 3);
    expect(up.at(-1)).toMatch(/^> \[!info\] .*‸/);
    await press(view, "x");
    expect(kinds(view)[0]).toBe("callout-title");
  });

  test("ArrowRight and ArrowLeft never stop among the >s of a row", async ({ signal }) => {
    const view = mount(lines("> 前‸", "> | a |", "> |---|", "> | 一 |", "> 後"));
    const forward = ["> | ‸a |", "> | a‸ |", "> | ‸一 |", "> | 一‸ |", "‸> 後"];
    expect(await walk(view, signal, "{ArrowRight}", 5)).toEqual(forward);
    const backward = [...forward.slice(0, -1).toReversed(), "> 前‸"];
    expect(await walk(view, signal, "{ArrowLeft}", 5)).toEqual(backward);
  });

  test("a header and Enter make one, filled and left in the quote", async () => {
    const view = mount("> [!info] 標題\n> ‸");
    await press(view, "| 名稱 | 價格 |{Enter}甲地{Tab}100{Enter}{Enter}後文");
    expect(view.text()).toBe(
      lines("> [!info] 標題", "> | 名稱 | 價格 |", "> | --- | --- |", "> | 甲地 | 100 |", "> 後文"),
    );
    expect(kinds(view)).toEqual(["callout-title", ...Array<string>(3).fill("table-row"), "quote"]);
  });

  test("its source is drawn as the quote's lines, the >s with the selection alone", async () => {
    const view = mount(lines("‸首", "> [!info] 標題", "> 前文", quoted(TABLE)));
    await mouse.move(1, 1);
    toggleOf(view).click();
    await view.settled();
    expect(kinds(view).slice(3)).toEqual(Array(4).fill("quote"));
    expect(charBox(view, 4, 2).left).toBeCloseTo(charBox(view, 2, 2).left, 0);
    const markOf = (line: number) =>
      lineAt(view, line).querySelector(".kushi-line-mark") ?? panic("no >");
    expect(isShown(markOf(5))).toBe(false);
    const place = { line: 5, column: 6 };
    view.select({ anchor: place, focus: place });
    await view.settled();
    expect(isShown(markOf(5))).toBe(true);
    expect(boxOf(markOf(5)).left).toBeGreaterThanOrEqual(boxOf(tableOf(view)).left);
    // Lined up with those of the quote's other lines.
    expect(boxOf(markOf(5)).right).toBeCloseTo(boxOf(markOf(2)).right, 0);
    await press(view, "{End} 三 |");
    expect(view.text()).toContain("> | 甲地 | 100 | 三 |");
    toggleOf(view).click();
    await view.settled();
    expect(kinds(view).slice(3)).toEqual(Array(4).fill("table-row"));
  });

  test("a drag over its cells selects them, and copying gives the quote's Markdown", async () => {
    const view = mount(lines(quoted(TABLE), "", "後"));
    const [from, to] = [cellAt(view, 2, 0), cellAt(view, 3, 1)].map((cell) => boxOf(cell));
    if (from === undefined || to === undefined) panic("no cells");
    await mouse.drag(
      { x: from.left + 1, y: from.top + from.height / 2 },
      { x: to.right - 1, y: to.top + to.height / 2 },
    );
    await view.settled();
    await withClipboard(async () => {
      await userEvent.copy();
      await press(view, "{Delete}");
      const cleared = [
        ...quoted(TABLE).split("\n").slice(0, 2),
        "> |  |  |",
        "> |  |  |",
        "",
        "後",
      ];
      expect(view.text()).toBe(lines(...cleared));
      await press(view, "{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}");
      await userEvent.paste();
      await view.settled();
      expect(view.text()).toBe(lines(...cleared, "> | 甲地 | 100 |", "> | 乙地 | 2000 |"));
    });
  });
});

describe.runIf(inChromium)("composing in a table", () => {
  const compose = (text: string) =>
    cdp().send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  const commit = (text: string) => cdp().send("Input.insertText", { text });

  const row = (text: string) => lines("| a | b |", "|---|---|", text);

  test.each([
    { where: "after a cell's text", before: "| 一‸ | 二 |", after: "| 一注音‸ | 二 |" },
    { where: "before a cell's text", before: "| 一 | ‸二 |", after: "| 一 | 注音‸二 |" },
    { where: "in an empty cell", before: "| ‸ | 二 |", after: "| 注音‸ | 二 |" },
    { where: "in the last, empty cell", before: "| 一 | ‸ |", after: "| 一 | 注音‸ |" },
    { where: "between two |s", before: "|‸|二|", after: "| 注音‸ |二|" },
    { where: "in a cell not written", before: "| 一 |+1‸", after: "| 一 | 注音‸ |" },
    { where: "after a <br>", before: "| 一<br>‸ | 二 |", after: "| 一<br>注音‸ | 二 |" },
    { where: "before a <br>", before: "| ‸<br>一 | 二 |", after: "| 注音‸<br>一 | 二 |" },
    { where: "in bold", before: "| **一‸** | 二 |", after: "| **一注音‸** | 二 |" },
    { where: "over part of a cell", before: "| 一«二三‸ | 四 |", after: "| 一注音‸ | 四 |" },
    { where: "over cells", before: "| 一«二 | 三‸四 |", after: "| 一注音‸ | 四 |" },
  ])("$where puts the text there", async ({ before, after }) => {
    const view = mount(row(before));
    await compose("ㄓ");
    await compose("ㄓㄨˋ");
    await compose("注音");
    await commit("注音");
    await view.settled();
    expect(shown(view.state())).toBe(row(after));
  });

  test("in a callout, it goes in the cell too, one with text and an empty one", async () => {
    const quoted = (text: string) =>
      lines("> [!info] 標題", "> | a | b |", "> |---|---|", `> ${text}`);
    const view = mount(quoted("| 一‸ |  |"));
    await compose("ㄓ");
    await commit("注");
    await view.settled();
    expect(shown(view.state())).toBe(quoted("| 一注‸ |  |"));
    await press(view, "{Tab}");
    await compose("ㄧ");
    await commit("音");
    await view.settled();
    expect(shown(view.state())).toBe(quoted("| 一注 | 音‸ |"));
  });

  test("cancelled, it leaves the cell as it was", async () => {
    const view = mount(row("| ‸ | 二 |"));
    await compose("ㄓ");
    await compose("");
    await view.settled();
    expect(shown(view.state())).toBe(row("| ‸ | 二 |"));
    await press(view, "x");
    expect(view.text()).toBe(row("| x | 二 |"));
  });

  test.each([
    { where: "in the last cell", text: row("| 一 | 二‸ |") },
    { where: "in an empty last row", text: row("| ‸ |  |") },
    { where: "after a header row", text: "| a | b |‸" },
  ])("Enter, Tab and Backspace are the IME's $where", async ({ text }) => {
    const view = mount(text);
    await compose("ㄓ");
    for (const code of ["Enter", "Tab", "Backspace"]) {
      await cdp().send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Process",
        code,
        windowsVirtualKeyCode: 229,
        nativeVirtualKeyCode: 229,
      });
    }
    await commit("注");
    await view.settled();
    expect(shown(view.state())).toBe(text.replace("‸", "注‸"));
  });

  test("Enter, Tab and the arrow keys are the IME's", async () => {
    const view = mount(row("| 一‸ | 二 |"));
    await compose("注");
    for (const code of ["Enter", "Tab", "ArrowDown", "ArrowRight"]) {
      await cdp().send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Process",
        code,
        windowsVirtualKeyCode: 229,
        nativeVirtualKeyCode: 229,
      });
    }
    expect(view.composing()).toBe(true);
    await commit("注");
    await view.settled();
    expect(shown(view.state())).toBe(row("| 一注‸ | 二 |"));
  });
});
