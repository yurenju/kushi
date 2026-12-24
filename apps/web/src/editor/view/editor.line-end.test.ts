import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { caret, type Selection } from "@kushi/core/editor/core/index.ts";
import type { EditorView } from "./index.ts";
import {
  mountForTest as mount,
  ONE_CALL_AT_A_TIME_TIMEOUT_MS,
  placeCaret,
  unmountAll,
  whileRunning,
} from "./testing.ts";

afterEach(unmountAll);
afterEach(() => vi.restoreAllMocks());

const press = async (view: EditorView, keys: string): Promise<Selection> => {
  await userEvent.keyboard(keys);
  await view.settled();
  return view.state().selection;
};

/** Lines that start with hanging text, and the column that text ends at. */
const LINES = [
  { text: "- [ ] 買票", markEnd: 6 },
  { text: "- 買票", markEnd: 2 },
  { text: "- **買票**", markEnd: 2 },
  { text: "- ", markEnd: 2 },
  { text: "1. 買票", markEnd: 3 },
  { text: "  - 買票", markEnd: 4 },
  { text: "## 買票", markEnd: 3 },
  { text: "> 買票", markEnd: 2 },
  { text: "> - 買票", markEnd: 4 },
  { text: "> [!info] 買票", markEnd: 2 },
];

// Two calls to the browser for each column of the mark, at most 14.
describe.for(LINES)("End in the mark of $text", ({ text, markEnd }) => {
  const columns = Array.from({ length: markEnd + 1 }, (_, column) => column);

  test(
    "goes to the end of the line from every column",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ signal }) => {
      const view = mount(`${text}\n正文`);
      const ends: Selection[] = [];
      for (const column of whileRunning(signal, columns)) {
        await placeCaret(view, 0, column);
        ends.push(await press(view, "{End}"));
      }
      expect(ends).toEqual(columns.map(() => caret(0, text.length)));
    },
  );

  test(
    "with Shift, selects to the end of the line from every column",
    { timeout: ONE_CALL_AT_A_TIME_TIMEOUT_MS },
    async ({ signal }) => {
      const view = mount(`${text}\n正文`);
      const ends: Selection[] = [];
      for (const column of whileRunning(signal, columns)) {
        await placeCaret(view, 0, column);
        ends.push(await press(view, "{Shift>}{End}{/Shift}"));
      }
      const focus = { line: 0, column: text.length };
      expect(ends).toEqual(columns.map((column) => ({ anchor: { line: 0, column }, focus })));
    },
  );
});

describe("End at the start of a list item", () => {
  test("after Ctrl+Home goes to the end of the line, and stays there", async () => {
    const view = mount("- [ ] 買票\n正文");
    await placeCaret(view, 1, 0);
    await press(view, "{Control>}{Home}{/Control}");
    expect(await press(view, "{End}")).toEqual(caret(0, 8));
    expect(await press(view, "{End}")).toEqual(caret(0, 8));
  });

  test("goes to the end of the visual row when the item wraps, as from its text", async () => {
    const text = `- ${"很長的項目".repeat(12)}`;
    const view = mount(text);
    view.element.parentElement?.style.setProperty("inline-size", "240px");
    const caretBox = () =>
      view.element.parentElement?.querySelector(".kushi-caret")?.getBoundingClientRect();
    await placeCaret(view, 0, 2);
    const fromText = await press(view, "{End}");
    const drawnFromText = caretBox();
    expect(fromText.focus.column).toBeLessThan(text.length);
    await placeCaret(view, 0, 0);
    expect(await press(view, "{End}")).toEqual(fromText);
    // At the end of the first row, not the start of the second: the same column.
    expect(caretBox()).toEqual(drawnFromText);
  });

  test("with Shift, keeps where a selection made upwards began", async () => {
    const view = mount("- 買票\n正文");
    view.select({ anchor: { line: 1, column: 1 }, focus: { line: 0, column: 0 } });
    await view.settled();
    expect(await press(view, "{Shift>}{End}{/Shift}")).toEqual({
      anchor: { line: 1, column: 1 },
      focus: { line: 0, column: 4 },
    });
  });

  test("Cmd+Right does the same on Apple platforms", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh; Intel Mac OS X");
    const view = mount("- 買票\n正文");
    await placeCaret(view, 0, 0);
    expect(await press(view, "{Meta>}{ArrowRight}{/Meta}")).toEqual(caret(0, 4));
    await placeCaret(view, 0, 1);
    expect(await press(view, "{Meta>}{Shift>}{ArrowRight}{/Shift}{/Meta}")).toEqual({
      anchor: { line: 0, column: 1 },
      focus: { line: 0, column: 4 },
    });
  });
});
