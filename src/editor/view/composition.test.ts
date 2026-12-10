import { afterEach, describe, expect, test } from "vitest";
import { cdp } from "vitest/browser";
import { panic } from "../../lib/result/index.ts";
import { caret } from "../core/index.ts";
import { type EditorView, mountEditor } from "./index.ts";

// IME composition is simulated over CDP: `Input.imeSetComposition` starts or
// updates a composition (an empty string cancels it), `Input.insertText`
// commits it. See docs/agents/editor-input.md.

const views: EditorView[] = [];

const mount = (text: string): EditorView => {
  const host = document.createElement("div");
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

const lineAt = (view: EditorView, index: number): Element =>
  view.element.children[index] ?? panic(`no line ${index}`);

const placeCaret = async (view: EditorView, line: number, column: number) => {
  view.select(caret(line, column));
  await expect.poll(() => view.state().selection).toEqual(caret(line, column));
};

/** Shows `text` as the composition in progress, the way an IME does for each key. */
const compose = (text: string) =>
  cdp().send("Input.imeSetComposition", {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });

/** Ends the composition with `text`, as picking a candidate does. */
const commit = (text: string) => cdp().send("Input.insertText", { text });

describe("composing with an IME", () => {
  test("a composed word goes into the note where the caret was", async () => {
    const view = mount("我想\n下一行");
    await placeCaret(view, 0, 2);
    await compose("ㄓ");
    await compose("ㄓㄨˋ");
    await compose("注音");
    await commit("注音");
    expect(view.text()).toBe("我想注音\n下一行");
    expect(view.state().selection).toEqual(caret(0, 4));
    expect(lineAt(view, 0).textContent).toBe("我想注音");
  });
});
