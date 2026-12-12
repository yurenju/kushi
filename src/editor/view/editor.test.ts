import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "../../lib/result/index.ts";
import { caret } from "../core/index.ts";
import { type EditorView, mountEditor } from "./index.ts";
import { inChromium } from "./testing.ts";

const views: EditorView[] = [];

const mount = (text: string): EditorView => {
  const host = document.createElement("div");
  // The app supplies the design tokens; these are the two the layout depends on.
  host.style.setProperty("--note-body", "300 17px/1.8 sans-serif");
  host.style.setProperty("--paragraph-gap", "0.9em");
  document.body.append(host);
  const view = mountEditor(host, text);
  views.push(view);
  view.focus();
  return view;
};

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
  }
  document.body.replaceChildren();
});

/** The elements that draw each line, in order. */
const lineElements = (view: EditorView): HTMLElement[] =>
  Array.from(view.element.children).filter((child) => child instanceof HTMLElement);

const lineAt = (view: EditorView, index: number): HTMLElement =>
  lineElements(view)[index] ?? panic(`no line ${index}`);

/** Puts the caret at `line`, `column` and gives the browser a moment to settle. */
const placeCaret = async (view: EditorView, line: number, column: number) => {
  view.select(caret(line, column));
  await expect.poll(() => view.state().selection).toEqual(caret(line, column));
};

describe("showing a note", () => {
  test("draws one element per line of raw text, Markdown shown as plain text", () => {
    const view = mount("# 標題\n**粗體**\n\n- 清單");
    expect(lineElements(view).map((line) => line.textContent)).toEqual([
      "# 標題",
      "**粗體**",
      "",
      "- 清單",
    ]);
  });

  test("keeps trailing spaces visible as part of the line", () => {
    const view = mount("a  \nb");
    expect(lineAt(view, 0).textContent).toBe("a  ");
  });

  test.runIf(inChromium)(
    "body text turns to weight 400 only below 1.5 device pixels per CSS pixel",
    async () => {
      mount("正文");
      // Emulating a pixel ratio from the test does not re-evaluate the test
      // frame's stylesheets, only matchMedia, so ask matchMedia whether the
      // rule that turns body text to 400 applies at each ratio.
      const regularBody = [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .find(
          (rule): rule is CSSMediaRule =>
            rule instanceof CSSMediaRule &&
            [...rule.cssRules].some(
              (inner) =>
                inner instanceof CSSStyleRule &&
                inner.selectorText === ".kushi-editor" &&
                inner.style.fontWeight === "400",
            ),
        );
      const condition = regularBody?.conditionText ?? panic("no rule turns body text to 400");
      const regularAt = async (deviceScaleFactor: number) => {
        await cdp().send("Emulation.setDeviceMetricsOverride", {
          width: 0,
          height: 0,
          deviceScaleFactor,
          mobile: false,
        });
        await expect.poll(() => devicePixelRatio).toBe(deviceScaleFactor);
        return matchMedia(condition).matches;
      };
      try {
        expect(await regularAt(1)).toBe(true);
        expect(await regularAt(1.25)).toBe(true);
        expect(await regularAt(1.5)).toBe(false);
        expect(await regularAt(2)).toBe(false);
      } finally {
        await cdp().send("Emulation.clearDeviceMetricsOverride");
      }
    },
  );
});

describe("typing", () => {
  test("letters, digits and punctuation appear where the caret is", async () => {
    const view = mount("ab\ncd");
    await placeCaret(view, 0, 1);
    await userEvent.keyboard("Xy 12,.!");
    expect(view.text()).toBe("aXy 12,.!b\ncd");
    expect(lineAt(view, 0).textContent).toBe("aXy 12,.!b");
    expect(view.state().selection).toEqual(caret(0, 9));
  });

  test("clicking a line puts the caret on it", async () => {
    const view = mount("first line\nsecond line\nthird line");
    await userEvent.click(lineAt(view, 1), { position: { x: 1, y: 5 } });
    await expect.poll(() => view.state().selection).toEqual(caret(1, 0));
    await userEvent.keyboard("Z");
    expect(view.text()).toBe("first line\nZsecond line\nthird line");
  });

  test("redraws only the lines an edit touched", async () => {
    const view = mount("one\ntwo\nthree");
    const [first, second, third] = lineElements(view);
    await placeCaret(view, 1, 3);
    await userEvent.keyboard("!");
    const after = lineElements(view);
    expect(after[0]).toBe(first);
    expect(after[2]).toBe(third);
    expect(after[1]?.textContent).toBe("two!");
    expect(second).toBeDefined();
  });
});

describe("deleting", () => {
  test("Backspace and Delete remove whole graphemes", async () => {
    const view = mount("a👩‍👩‍👧éb");
    await placeCaret(view, 0, "a👩‍👩‍👧".length);
    await userEvent.keyboard("{Backspace}");
    expect(view.text()).toBe("aéb");
    await userEvent.keyboard("{Delete}");
    expect(view.text()).toBe("ab");
    expect(lineAt(view, 0).textContent).toBe("ab");
  });

  test("Backspace at the start of a line joins it to the line above", async () => {
    const view = mount("one\ntwo\nthree");
    await placeCaret(view, 1, 0);
    await userEvent.keyboard("{Backspace}");
    expect(view.text()).toBe("onetwo\nthree");
    expect(lineElements(view).map((line) => line.textContent)).toEqual(["onetwo", "three"]);
    expect(view.state().selection).toEqual(caret(0, 3));
  });
});

describe("line breaks and paragraphs", () => {
  test("Enter inserts one newline; the new line sits right below, with no paragraph gap", async () => {
    const view = mount("abcd");
    await placeCaret(view, 0, 2);
    await userEvent.keyboard("{Enter}");
    expect(view.text()).toBe("ab\ncd");
    expect(view.state().selection).toEqual(caret(1, 0));
    const [top, bottom] = lineElements(view).map((line) => line.getBoundingClientRect());
    expect(bottom?.top).toBeCloseTo(top?.bottom ?? Number.NaN, 1);
  });

  test("a blank line is only paragraph-gap tall, and every blank line in a row is kept", () => {
    const view = mount("para one\n\n\n\npara two");
    const gap = Number.parseFloat(getComputedStyle(lineAt(view, 0)).fontSize) * 0.9;
    for (const index of [1, 2, 3]) {
      expect(lineAt(view, index).getBoundingClientRect().height).toBeCloseTo(gap, 0);
    }
    expect(lineAt(view, 0).getBoundingClientRect().height).toBeGreaterThan(gap * 1.5);
  });

  test("the caret can stop on a blank line and text typed there lands on it", async () => {
    const view = mount("one\n\n\ntwo");
    await userEvent.click(lineAt(view, 2));
    await expect.poll(() => view.state().selection).toEqual(caret(2, 0));
    await userEvent.keyboard("x");
    expect(view.text()).toBe("one\n\nx\ntwo");
  });
});

describe("the caret", () => {
  test("is drawn 2px wide where the selection is, on text and on a blank line", async () => {
    const view = mount("abc\n\nxyz");
    const drawn = () =>
      document.querySelector<HTMLElement>(".kushi-caret") ?? panic("no caret drawn");
    await placeCaret(view, 2, 1);
    expect(drawn().hidden).toBe(false);
    expect(drawn().getBoundingClientRect().width).toBe(2);
    const range = document.createRange();
    range.setStart(lineAt(view, 2).firstChild ?? panic("no text"), 1);
    expect(drawn().getBoundingClientRect().left).toBeCloseTo(range.getBoundingClientRect().left, 0);

    await placeCaret(view, 1, 0);
    expect(drawn().getBoundingClientRect().top).toBeCloseTo(
      lineAt(view, 1).getBoundingClientRect().top,
      0,
    );
  });

  test("is hidden while text is selected or the editor is not focused", async () => {
    const view = mount("abc");
    view.select({ anchor: { line: 0, column: 0 }, focus: { line: 0, column: 2 } });
    expect(document.querySelector<HTMLElement>(".kushi-caret")?.hidden).toBe(true);
    await placeCaret(view, 0, 1);
    view.element.blur();
    await expect.poll(() => document.querySelector<HTMLElement>(".kushi-caret")?.hidden).toBe(true);
  });
});

describe("moving the caret with the keyboard", () => {
  test("arrow keys, Home and End move natively and the model follows", async () => {
    const view = mount("hello\nworld");
    await placeCaret(view, 0, 2);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => view.state().selection).toEqual(caret(0, 3));
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => view.state().selection.focus.line).toBe(1);
    await userEvent.keyboard("{End}");
    await expect.poll(() => view.state().selection).toEqual(caret(1, 5));
    await userEvent.keyboard("{Home}");
    await expect.poll(() => view.state().selection).toEqual(caret(1, 0));
    await userEvent.keyboard("{ArrowLeft}");
    await expect.poll(() => view.state().selection).toEqual(caret(0, 5));
  });
});

describe("dragging and dropping text", () => {
  /** Fires an event the way the browser does for a drag, and says whether it was cancelled. */
  const fire = (view: EditorView, event: Event): boolean => {
    view.element.dispatchEvent(event);
    return event.defaultPrevented;
  };

  test("dropping text into the note changes nothing", () => {
    const view = mount("ab");
    view.select(caret(0, 1));
    const data = new DataTransfer();
    data.setData("text/plain", "dropped");
    const init = { dataTransfer: data, bubbles: true, cancelable: true };
    expect(fire(view, new DragEvent("drop", init))).toBe(true);
    const input = new InputEvent("beforeinput", { ...init, inputType: "insertFromDrop" });
    expect(fire(view, input)).toBe(true);
    expect(view.text()).toBe("ab");
  });

  test("dragging selected text out of the note neither starts nor deletes anything", () => {
    const view = mount("abcd");
    view.select({ anchor: { line: 0, column: 1 }, focus: { line: 0, column: 3 } });
    const init = { bubbles: true, cancelable: true };
    expect(fire(view, new DragEvent("dragstart", init))).toBe(true);
    const input = new InputEvent("beforeinput", { ...init, inputType: "deleteByDrag" });
    expect(fire(view, input)).toBe(true);
    expect(view.text()).toBe("abcd");
  });
});
