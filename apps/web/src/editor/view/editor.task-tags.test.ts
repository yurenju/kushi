import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { caret } from "@kushi/core/editor/core/index.ts";
import { inChromium, lineAt, mountForTest, unmountAll, withClipboard } from "./testing.ts";
import type { EditorView } from "./index.ts";
import { tagOfLine, type TaskTag } from "./task-tags.ts";

afterEach(unmountAll);

/** An editor whose vault has the tasks of `tags`, by ID, and what it asked for. */
const mount = (text: string, tags: Record<string, TaskTag> = { "t-1": { text: "明天" } }) => {
  const chosen: number[] = [];
  const moved: [string, boolean][] = [];
  const view = mountForTest(text, {
    tasks: {
      tagOf: (id) => tags[id],
      choose: (line) => chosen.push(line),
      finishing: () => [],
      linkMoved: (id, linked) => moved.push([id, linked]),
    },
  });
  return { view, chosen, moved, tags };
};

const tagOn = (view: EditorView, line: number): HTMLElement =>
  tagOfLine(lineAt(view, line)) ?? panic(`line ${line} has no tag`);

/** What is seen after the text of `line`; empty while nothing is. */
const shownAfter = (view: EditorView, line: number): string => {
  const tag = tagOfLine(lineAt(view, line));
  if (tag === undefined) return "";
  const { visibility, content } = getComputedStyle(tag, "::before");
  return visibility === "hidden" ? "" : (tag.dataset["text"] ?? content.slice(1, -1));
};

const HINT = "＋ 變成任務";

describe("what follows a checkbox", () => {
  test("a task line says its task's day, and never shows its ID", () => {
    const { view } = mount("- [ ] 買票 ^t-1\n- [ ] 沒有這個 ^t-9");
    expect(lineAt(view, 0).textContent).toBe("- [ ] 買票");
    expect(shownAfter(view, 0)).toBe("明天");
    expect(lineAt(view, 1).textContent).toBe("- [ ] 沒有這個");
    expect(shownAfter(view, 1)).toBe("");
    expect(view.text()).toBe("- [ ] 買票 ^t-1\n- [ ] 沒有這個 ^t-9");
  });

  test("a checkbox says it can be a task while it has the caret or the pointer, and nothing moves", async () => {
    const { view } = mount("- [ ] 買票\n- [ ] 訂房\n正文\n- [ ] ");
    const boxes = () =>
      [0, 1, 2].map((line) => {
        const { x, y, width, height } = lineAt(view, line).getBoundingClientRect();
        return [x, y, width, height];
      });
    view.select(caret(2, 0));
    const before = boxes();
    expect([0, 1, 2, 3].map((line) => shownAfter(view, line))).toEqual(["", "", "", ""]);
    view.select(caret(0, 6));
    expect(shownAfter(view, 0)).toBe(HINT);
    await userEvent.hover(lineAt(view, 1));
    expect(shownAfter(view, 1)).toBe(HINT);
    expect(boxes()).toEqual(before);
    // With no title it cannot be one.
    view.select(caret(3, 6));
    expect(shownAfter(view, 3)).toBe("");
  });

  test("its name says which task", () => {
    const { view } = mount("- [ ] 買票 ^t-1\n- [ ] 訂房");
    expect(tagOn(view, 0).ariaLabel).toBe("明天，「買票」的日期");
    expect(tagOn(view, 1).ariaLabel).toBe("把「訂房」變成任務");
  });

  test("a press on it asks what to do, and leaves the caret and the focus", async () => {
    const { view, chosen } = mount("- [ ] 買票 ^t-1\n正文");
    view.select(caret(1, 1));
    await userEvent.click(tagOn(view, 0));
    expect(chosen).toEqual([0]);
    expect(view.state().selection).toEqual(caret(1, 1));
    expect(document.activeElement).toBe(view.element);
  });

  test("the hint goes below the text where there is no room after it", async () => {
    await page.viewport(400, 600);
    const { view } = mount(`- [ ] ${"字".repeat(60)}`);
    const element = lineAt(view, 0);
    const columns = Math.floor(
      (element.getBoundingClientRect().width -
        parseFloat(getComputedStyle(element).paddingInlineStart)) /
        16,
    );
    view.select(caret(0, 6));
    // A click where it is drawn reaches it: on the line's last row, then below.
    const hintAt = (x: number, y: number) =>
      document.elementFromPoint(x, y) === tagOfLine(lineAt(view, 0));
    const place = () => {
      const end = tagOn(view, 0).getBoundingClientRect();
      return {
        after: hintAt(end.right + 20, end.top + end.height / 2),
        below: hintAt(end.left - 20, end.bottom + 8),
      };
    };
    view.select({ anchor: { line: 0, column: 6 }, focus: { line: 0, column: 66 } });
    await userEvent.keyboard("短");
    expect(place()).toEqual({ after: true, below: false });
    await userEvent.keyboard("字".repeat(columns - 2));
    expect(place()).toEqual({ after: false, below: true });
  });
});

describe("editing a task line", () => {
  const raw = "- [ ] 買票 ^t-1";

  test("the caret stops at the end of its text", async () => {
    const { view } = mount(`${raw}\n正文`);
    view.select(caret(0, 6));
    await userEvent.keyboard("{End}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 8));
    await userEvent.keyboard("{ArrowRight}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(1, 0));
    await userEvent.keyboard("{ArrowLeft}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 8));
  });

  test("typing, Backspace and Delete at the end are the title's", async () => {
    const { view } = mount(`${raw}\n正文`);
    view.select(caret(0, 6));
    await userEvent.keyboard("{End}了{Backspace}{Backspace}");
    expect(view.text()).toBe("- [ ] 買 ^t-1\n正文");
    await userEvent.keyboard("{Delete}");
    expect(view.text()).toBe("- [ ] 買正文 ^t-1");
  });

  test("a caret the browser puts in what follows the line goes back to the title's end", async () => {
    // As Firefox's End does: nothing composed there would be in the text.
    const { view } = mount(`${raw}\n正文`);
    view.select(caret(0, 6));
    const tag = tagOn(view, 0);
    document.getSelection()?.collapse(tag, 0);
    await view.settled();
    await expect.poll(() => tag.contains(document.getSelection()?.focusNode ?? null)).toBe(false);
    expect(view.state().selection).toEqual(caret(0, 8));
  });

  test("Ctrl+Backspace after a click past the day deletes a word of the title", async () => {
    const { view } = mount("- [ ] buy tickets ^t-1");
    const line = lineAt(view, 0);
    const box = line.getBoundingClientRect();
    await userEvent.click(line, { position: { x: box.width - 4, y: box.height / 2 } });
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 17));
    await userEvent.keyboard("{Control>}{Backspace}{/Control}");
    expect(view.text()).toBe("- [ ] buy  ^t-1");
  });

  test("Enter in the title leaves the ID on the first line", async () => {
    const { view } = mount(raw);
    view.select(caret(0, 7));
    await userEvent.keyboard("{Enter}");
    expect(view.text()).toBe("- [ ] 買 ^t-1\n- [ ] 票");
    expect([shownAfter(view, 0), shownAfter(view, 1)]).toEqual(["明天", HINT]);
  });

  test.runIf(inChromium)("a composition at the end is the title's", async () => {
    const { view } = mount(raw);
    view.select(caret(0, 6));
    await userEvent.keyboard("{End}");
    await view.settled();
    await cdp().send("Input.imeSetComposition", {
      text: "ㄑㄩˋ",
      selectionStart: 3,
      selectionEnd: 3,
    });
    expect(shownAfter(view, 0)).toBe("明天");
    await cdp().send("Input.insertText", { text: "去" });
    await view.settled();
    expect(view.text()).toBe("- [ ] 買票去 ^t-1");
    expect(shownAfter(view, 0)).toBe("明天");
  });

  test("a copy of the line has the ID, and pasted it is the same task", async () => {
    const { view } = mount(`${raw}\n`);
    view.select({ anchor: { line: 0, column: 0 }, focus: { line: 0, column: 8 } });
    await withClipboard(async () => {
      await userEvent.copy();
      view.select(caret(1, 0));
      await userEvent.paste();
    });
    expect(view.text()).toBe(`${raw}\n${raw}`);
    expect(shownAfter(view, 1)).toBe("明天");
  });
});

describe("linking a line", () => {
  test("is one undo step, which tells of the task as it goes and comes", async () => {
    const { view, moved } = mount("- [x] 買票");
    view.content.linkTask(0, "t-1");
    expect(view.text()).toBe("- [x] 買票 ^t-1");
    expect(shownAfter(view, 0)).toBe("明天");
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(view.text()).toBe("- [x] 買票");
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(view.text()).toBe("- [x] 買票 ^t-1");
    view.content.linkTask(0, undefined);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(view.text()).toBe("- [x] 買票 ^t-1");
    expect(moved).toEqual([
      ["t-1", false],
      ["t-1", true],
      ["t-1", true],
    ]);
  });

  test("undoing the deletion of a line tells of no task", async () => {
    const { view, moved } = mount("- [ ] 買票 ^t-1");
    view.select({ anchor: { line: 0, column: 0 }, focus: { line: 0, column: 8 } });
    await userEvent.keyboard("{Backspace}");
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(view.text()).toBe("- [ ] 買票 ^t-1");
    expect(moved).toEqual([]);
  });

  test("the days are said again when they change, on the same element", () => {
    const { view, tags } = mount("- [ ] 買票 ^t-1");
    const tag = tagOn(view, 0);
    tags["t-1"] = { text: "今天", tone: "today" };
    view.refreshTaskTags();
    expect(shownAfter(view, 0)).toBe("今天");
    delete tags["t-1"];
    view.refreshTaskTags();
    expect(shownAfter(view, 0)).toBe(HINT);
    expect(tagOn(view, 0)).toBe(tag);
  });
});

describe("Ctrl+Enter", () => {
  test("asks what to do on a checkbox or a task line, and is let through elsewhere", async () => {
    const { view, chosen } = mount("- [ ] 買票 ^t-1\n- [ ] 訂房\n正文\n- [ ] ");
    const letThrough: boolean[] = [];
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter") letThrough.push(!event.defaultPrevented);
    };
    document.addEventListener("keydown", onKey);
    for (const line of [0, 1, 2, 3]) {
      view.select(caret(line, 0));
      // Only the key: what the browser does with one let through is its own.
      view.element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
    view.select(caret(0, 6));
    view.element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    );
    document.removeEventListener("keydown", onKey);
    expect(chosen).toEqual([0, 1]);
    expect(letThrough).toEqual([false, false, true, true, true]);
  });
});

describe("task lines aligned with their tasks", () => {
  const TEXT = "- [ ] 買票 ^t-1\n正文";
  const rename = (view: EditorView, title: string) =>
    view.content.alignTaskLines(() => [{ line: 0, title }]);

  test("the caret stays where it is, and undo passes the change over", async () => {
    const { view } = mount(TEXT);
    let changes = 0;
    view.content.onTextChange(() => (changes += 1));
    view.focus();
    view.select(caret(1, 1));
    await userEvent.keyboard("了");
    rename(view, "買車票");
    expect(view.text()).toBe("- [ ] 買車票 ^t-1\n正了文");
    expect(changes).toBe(2);
    expect(view.state().selection).toEqual(caret(1, 2));
    expect(document.activeElement).toBe(view.element);
    await userEvent.keyboard("{Control>}z{/Control}{Control>}z{/Control}");
    expect(view.text()).toBe("- [ ] 買車票 ^t-1\n正文");
  });

  test("the page stays where it is, and an editor without the focus does not take it", () => {
    const { view } = mount(`${TEXT}\n`.repeat(80));
    view.element.blur();
    window.scrollTo(0, 400);
    rename(view, "買車票");
    expect(window.scrollY).toBe(400);
    expect(document.activeElement).not.toBe(view.element);
  });

  test("the line of the caret is one being typed on, as long as the editor has the focus", async () => {
    const { view } = mount(TEXT);
    view.element.blur();
    let left = 0;
    view.onLineLeft(() => (left += 1));
    const typing = () => {
      let lines: readonly number[] = [];
      view.content.alignTaskLines((_, on) => {
        lines = [...on];
        return [];
      });
      return lines;
    };
    expect(typing()).toEqual([]);
    view.focus();
    view.select(caret(0, 6));
    await view.settled();
    expect(typing()).toEqual([0]);
    await userEvent.keyboard("{ArrowRight}");
    await view.settled();
    expect(left).toBe(0);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => left).toBe(1);
    expect(typing()).toEqual([1]);
    view.element.blur();
    expect(left).toBe(2);
    expect(typing()).toEqual([]);
  });

  test.runIf(inChromium)("waits for a composition to end", async () => {
    const { view } = mount(TEXT);
    view.focus();
    view.select(caret(1, 2));
    await cdp().send("Input.imeSetComposition", { text: "ㄊ", selectionStart: 1, selectionEnd: 1 });
    expect(view.composing()).toBe(true);
    rename(view, "買車票");
    expect(lineAt(view, 0).textContent).toBe("- [ ] 買票");
    await cdp().send("Input.insertText", { text: "他" });
    await view.settled();
    expect(view.text()).toBe("- [ ] 買車票 ^t-1\n正文他");
  });
});
