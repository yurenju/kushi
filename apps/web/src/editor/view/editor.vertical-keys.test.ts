import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { caret, type Position } from "@kushi/core/editor/core/index.ts";
import type { EditorView } from "./index.ts";
import { platform } from "./keyboard.ts";
import {
  charBox,
  inChromium,
  mountForTest as mount,
  mouse,
  ONE_CALL_AT_A_TIME_TIMEOUT_MS,
  placeCaret,
  unmountAll,
  whileRunning,
} from "./testing.ts";

afterEach(unmountAll);
afterEach(() => vi.restoreAllMocks());

const at = (line: number, column: number): Position => ({ line, column });

/** Presses `key` `times` times and returns where the focus is after each. */
const focusAfterEach = async (
  view: EditorView,
  signal: AbortSignal,
  key: string,
  times: number,
): Promise<Position[]> => {
  const focuses: Position[] = [];
  for (const _ of whileRunning(signal, times)) {
    await userEvent.keyboard(key);
    await view.settled();
    focuses.push(view.state().selection.focus);
  }
  return focuses;
};

// Lines that start with hanging text: one line for each of `starts`, which
// is where its text begins. All the text is 中文字, so a column of the text
// is at the same place in lines of the same level.
const NOTES = [
  { name: "bullets", text: "- 中文字\n- 中文字\n- 中文字", starts: [2, 2, 2] },
  { name: "tasks", text: "- [ ] 中文字\n- [x] 中文字\n- [ ] 中文字", starts: [6, 6, 6] },
  { name: "numbers", text: "1. 中文字\n2. 中文字\n3. 中文字", starts: [3, 3, 3] },
  { name: "quotes", text: "> 中文字\n> 中文字\n> 中文字", starts: [2, 2, 2] },
  { name: "nested quotes", text: "> > 中文字\n> > 中文字\n> > 中文字", starts: [4, 4, 4] },
  { name: "lists in quotes", text: "> - 中文字\n> - [ ] 中文字\n> 1. 中文字", starts: [4, 8, 5] },
  { name: "nested items", text: "  - 中文字\n  - [ ] 中文字\n  1. 中文字", starts: [4, 8, 5] },
  { name: "headings", text: "## 中文字\n## 中文字\n## 中文字", starts: [3, 3, 3] },
];

describe.for(NOTES)("↑ and ↓ in $name", ({ text, starts }) => {
  /** Where each line has the character `offset` into its text. */
  const stops = (offset: number) => starts.map((start, line) => at(line, start + offset));

  // Four presses, one call each. Each place in a view of its own: Firefox keeps the column to come back to
  // when a script sets the selection, as it does not for a click.
  test.for([0, 1, 3].flatMap((offset) => [false, true].map((extend) => ({ offset, extend }))))(
    "move one row a press from $offset characters into the text (with Shift: $extend)",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ offset, extend }, { signal }) => {
      const press = (key: string) => (extend ? `{Shift>}{${key}}{/Shift}` : `{${key}}`);
      const [first = at(0, 0), second = at(0, 0), third = at(0, 0)] = stops(offset);
      const view = mount(text);
      await placeCaret(view, first.line, first.column);
      const down = await focusAfterEach(view, signal, press("ArrowDown"), 2);
      expect(down).toEqual([second, third]);
      expect(view.state().selection.anchor).toEqual(extend ? first : third);
      await placeCaret(view, third.line, third.column);
      const up = await focusAfterEach(view, signal, press("ArrowUp"), 2);
      expect(up).toEqual([second, first]);
      expect(view.state().selection.anchor).toEqual(extend ? third : first);
    },
  );

  // Two presses for each column of the marks, at most 16.
  test(
    "from the marks, move to the start of the next row's text",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ signal }) => {
      const view = mount(text);
      const start = starts[1] ?? 0;
      for (const column of whileRunning(signal, start)) {
        await placeCaret(view, 1, column);
        expect(await focusAfterEach(view, signal, "{ArrowDown}", 1)).toEqual([
          at(2, starts[2] ?? 0),
        ]);
        await placeCaret(view, 1, column);
        expect(await focusAfterEach(view, signal, "{ArrowUp}", 1)).toEqual([at(0, starts[0] ?? 0)]);
      }
    },
  );
});

describe("↑ and ↓ around lines that start with marks", () => {
  test("come back to the column after a shorter line and an empty item", async ({ signal }) => {
    const view = mount("- 中文字\n- 中\n- \n- [ ] \n- 中文字");
    await placeCaret(view, 0, 5);
    const down = [at(1, 3), at(2, 2), at(3, 6), at(4, 5)];
    expect(await focusAfterEach(view, signal, "{ArrowDown}", 4)).toEqual(down);
    expect(await focusAfterEach(view, signal, "{ArrowUp}", 4)).toEqual([
      at(3, 6),
      at(2, 2),
      at(1, 3),
      at(0, 5),
    ]);
  });

  test("go from plain lines into a list and out again", async ({ signal }) => {
    const view = mount("中文字中文\n- 中文字\n中文字中文");
    await placeCaret(view, 0, 0);
    expect(await focusAfterEach(view, signal, "{ArrowDown}", 2)).toEqual([at(1, 2), at(2, 0)]);
    await placeCaret(view, 2, 0);
    expect(await focusAfterEach(view, signal, "{ArrowUp}", 2)).toEqual([at(1, 2), at(0, 0)]);
  });

  test("go through each row of an item that wraps", async ({ signal }) => {
    const view = mount(`- 中文字\n- ${"字".repeat(25)}\n- 中文字`);
    // The indent and ten characters.
    view.element.parentElement?.style.setProperty("inline-size", "184px");
    await placeCaret(view, 0, 3);
    const rows = [at(1, 3), at(1, 13), at(1, 23)];
    expect(await focusAfterEach(view, signal, "{ArrowDown}", 4)).toEqual([...rows, at(2, 3)]);
    expect(await focusAfterEach(view, signal, "{ArrowUp}", 4)).toEqual([
      ...rows.toReversed(),
      at(0, 3),
    ]);
  });

  test("↑ on the first row goes to the start of the text, not into the marks", async ({
    signal,
  }) => {
    const view = mount("- [ ] 中文字\n- [ ] 中文字");
    await placeCaret(view, 0, 8);
    expect(await focusAfterEach(view, signal, "{ArrowUp}", 2)).toEqual([at(0, 6), at(0, 6)]);
  });

  // On Apple platforms, from the end the key goes towards.
  test.skipIf(platform() === "apple").for([
    { name: "downwards", key: "{ArrowUp}", anchor: at(1, 3), focus: at(2, 1), end: caret(1, 2) },
    { name: "upwards", key: "{ArrowDown}", anchor: at(2, 4), focus: at(1, 3), end: caret(2, 3) },
  ])("leave a selection made $name from its focus", async (made, { signal }) => {
    const view = mount("- 中文字\n- 中文字\n- 中文字\n- 中文字");
    view.select({ anchor: made.anchor, focus: made.focus });
    await view.settled();
    await focusAfterEach(view, signal, made.key, 1);
    expect(view.state().selection).toEqual(made.end);
  });

  test("Shift+↑ from the marks of the first line selects nothing", async ({ signal }) => {
    const view = mount("- 中文字\n- 中文字");
    await placeCaret(view, 0, 0);
    await focusAfterEach(view, signal, "{Shift>}{ArrowUp}{/Shift}", 1);
    // Firefox goes to the start of the text.
    expect(view.state().selection.focus).toEqual(at(0, inChromium ? 0 : 2));
  });

  test("↑ on the first row that nothing above takes stays in the text", async ({ signal }) => {
    const view = mount("- 中文字\n- 中文字", { onUpFromTop: () => false });
    await placeCaret(view, 0, 4);
    expect(await focusAfterEach(view, signal, "{ArrowUp}", 1)).toEqual([at(0, 2)]);
  });

  test("Ctrl+↑ goes on to the items above", async ({ signal }) => {
    const view = mount("- 中文字\n- 中文字\n- 中文字");
    await placeCaret(view, 2, 4);
    const moves = await focusAfterEach(view, signal, "{Control>}{ArrowUp}{/Control}", 6);
    expect(moves.at(-1)?.line).toBe(0);
  });

  test("a click right before the text, then ↓, goes down a row, on Apple platforms too", async ({
    signal,
  }) => {
    // The name of a Mac's Chromium would have Firefox taken for it.
    if (inChromium) vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
    const view = mount("- 中文字\n- 中文字\n- 中文字");
    const { left, top, height } = charBox(view, 1, 2);
    await mouse.click(left - 1, top + height / 2);
    await view.settled();
    expect(await focusAfterEach(view, signal, "{ArrowDown}", 1)).toEqual([at(2, 2)]);
  });

  test("↓ scrolls a list that is only read", async ({ signal }) => {
    const view = mount(Array.from({ length: 200 }, () => "- 中文字").join("\n"));
    await placeCaret(view, 0, 3);
    scrollTo(0, 0);
    view.setReadOnly(true);
    await focusAfterEach(view, signal, "{ArrowDown}", 3);
    await expect.poll(() => scrollY).toBeGreaterThan(0);
  });

  test(
    "scroll to a row out of sight",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ signal }) => {
      const view = mount(Array.from({ length: 200 }, () => "- 中文字").join("\n"));
      const rowInSight = () => {
        const { top, bottom } = charBox(view, view.state().selection.focus.line, 2);
        return top >= 0 && bottom <= innerHeight;
      };
      for (const key of ["{ArrowDown}", "{Shift>}{ArrowDown}{/Shift}"]) {
        view.select(caret(0, 3));
        scrollTo(0, 0);
        // Forty presses, ten in each call.
        await focusAfterEach(view, signal, key.replace("ArrowDown", "ArrowDown>10/"), 4);
        expect(view.state().selection.focus).toEqual(at(40, 3));
        // Firefox scrolls a little after the key.
        await expect.poll(rowInSight).toBe(true);
      }
    },
  );

  test("Page Down and Page Up end in the text", async ({ signal }) => {
    const view = mount(Array.from({ length: 200 }, () => "1. 中文字").join("\n"));
    await placeCaret(view, 0, 4);
    const moves = [
      ...(await focusAfterEach(view, signal, "{PageDown}", 3)),
      ...(await focusAfterEach(view, signal, "{PageUp}", 2)),
    ];
    expect(moves.filter(({ column }) => column < 3)).toEqual([]);
  });
});
