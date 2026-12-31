// One note's text and undo history, shared by the views of it (窗格 side by side).
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  applyEditIntent,
  caret,
  type ContentInView,
  type ContentView,
  createNoteContent,
  type EditIntent,
  editKindOf,
  lineCount,
  lineText,
  type NoteContent,
  type NoteText,
  type Position,
  type Selection,
  serializeNoteText,
} from "./index.ts";

/** A view as the editor is one, without a screen: what it has is only what it was told, or did. */
const viewOn = (content: NoteContent) => {
  let note = content.note();
  let selection: Selection = caret(0, 0);
  let focused = false;
  let composed: string | undefined;
  let redrawn = 0;
  let at = 0;
  const view: ContentView = {
    selection: () => selection,
    typingLine: () => (focused ? selection.focus.line : undefined),
    finishComposing: () => finish(),
    follow: (change) => {
      if (composed !== undefined) panic("changed under a composition");
      ({ note, selection } = change);
      redrawn += 1;
    },
  };
  const shown: ContentInView = content.show(view);
  const edit = (intent: EditIntent) => {
    const before = { note, selection };
    const made = applyEditIntent(before, intent);
    at += 1;
    shown.record(before, made, editKindOf(intent), at);
    ({ note, selection } = made.state);
    shown.tell();
  };
  const finish = () => {
    if (composed === undefined) return;
    const text = composed;
    composed = undefined;
    shown.composing(false);
    edit({ _tag: "InsertText", text });
    shown.runWaiting();
  };
  const move = (way: "undo" | "redo") => {
    const moved = shown[way]();
    if (moved === undefined) return;
    ({ note, selection } = moved.state);
    shown.tell();
  };
  return {
    text: () => serializeNoteText(note),
    note: () => note,
    selection: () => selection,
    caret: () => `${selection.focus.line}:${selection.focus.column}`,
    redrawn: () => redrawn,
    select: (to: Selection) => (selection = to),
    focus: (on: boolean) => (focused = on),
    do: (intent: EditIntent) => shown.whenFree(() => edit(intent)),
    type: (text: string) => shown.whenFree(() => edit({ _tag: "InsertText", text })),
    undo: () => shown.whenFree(() => move("undo")),
    redo: () => shown.whenFree(() => move("redo")),
    compose: (text: string) => {
      if (composed === undefined) shown.composing(true);
      composed = text;
    },
    commit: finish,
    leave: shown.leave,
  };
};

const two = (text: string) => {
  const content = createNoteContent(text);
  const [left, right] = [viewOn(content), viewOn(content)];
  left.focus(true);
  return { content, left, right };
};

describe("two views of one note", () => {
  test("have the same text at once, the caret in the other staying with the text around it", () => {
    const { content, left, right } = two("甲\n乙\n丙");
    left.select(caret(1, 0));
    right.select(caret(2, 1));
    left.type("新\n的");
    expect(right.text()).toBe("甲\n新\n的乙\n丙");
    expect(content.text()).toBe(right.text());
    expect(right.caret()).toBe("3:1");
    expect(left.caret()).toBe("2:1");
    right.select(caret(2, 2));
    left.do({ _tag: "DeleteBackward" });
    expect(right.caret()).toBe("2:1");
    // At the very place typed at, it stays before what is typed.
    right.select(caret(2, 0));
    left.type("字");
    expect(right.caret()).toBe("2:0");
  });

  test("take back what was done in the order it was done, wherever it is asked for", () => {
    const { left, right } = two("");
    left.type("a");
    right.select(caret(0, 1));
    right.type("b");
    left.select(caret(0, 2));
    left.type("c");
    expect(left.text()).toBe("abc");
    right.undo();
    expect([left.text(), right.text()]).toEqual(["ab", "ab"]);
    left.undo();
    expect([left.text(), right.text()]).toEqual(["a", "a"]);
    left.undo();
    expect(right.text()).toBe("");
    right.redo();
    left.redo();
    right.redo();
    expect([left.text(), right.text()]).toEqual(["abc", "abc"]);
  });

  test("one goes, and the other goes on", () => {
    const { content, left, right } = two("甲");
    left.type("寫");
    left.leave();
    right.type("再");
    expect(content.text()).toBe("再寫甲");
    right.undo();
    right.undo();
    expect(content.text()).toBe("甲");
  });
});

describe("while an input method composes in one", () => {
  test("the other has nothing of it until it ends, then all of it once", () => {
    const { content, left, right } = two("甲\n乙");
    let changes = 0;
    content.onTextChange(() => (changes += 1));
    left.select(caret(0, 1));
    left.compose("ㄒ");
    left.compose("寫");
    expect(right.text()).toBe("甲\n乙");
    expect(right.redrawn()).toBe(0);
    left.commit();
    expect(right.text()).toBe("甲寫\n乙");
    expect(changes).toBe(1);
  });

  test("what comes from outside waits, and so does what is done in the other", async () => {
    const { content, left, right } = two("甲\n- [ ] 乙");
    left.select(caret(0, 1));
    left.compose("寫\n了");
    content.replace(() => [{ line: 0, from: 0, to: 1, text: "改過" }]);
    right.do({ _tag: "ToggleTask", line: 1 });
    let isOver = false;
    const over = content.composed().then(() => (isOver = true));
    expect(content.text()).toBe("甲\n- [ ] 乙");
    await Promise.resolve();
    expect(isOver).toBe(false);
    left.commit();
    await over;
    expect(left.text()).toBe("改過寫\n了\n- [ ] 乙");
    expect(right.text()).toBe(left.text());
  });

  test("a composition in a view the focus has left is over before the other is typed in", () => {
    const { content, left, right } = two("甲");
    left.select(caret(0, 1));
    left.compose("寫");
    left.focus(false);
    right.focus(true);
    right.type("前");
    expect(content.text()).toBe("前甲寫");
    expect(content.composing()).toBe(false);
  });
});

test("another version takes the place of the text, with nothing to undo, and who listens is not told", () => {
  const { content, left, right } = two("甲\n乙\n丙");
  left.type("寫");
  right.select(caret(2, 1));
  let changes = 0;
  content.onTextChange(() => (changes += 1));
  content.replaceAll("零\n甲\n乙\n丙");
  expect([left.text(), right.text()]).toEqual(["零\n甲\n乙\n丙", "零\n甲\n乙\n丙"]);
  expect(right.caret()).toBe("3:1");
  expect(changes).toBe(0);
  left.undo();
  expect(content.text()).toBe("零\n甲\n乙\n丙");
});

const pieces = fc.constantFrom("a", "中", "👩‍👩‍👧", "🙂", "🙃", " ", "\n", "- ", "- [ ] ", "> ");
const someText = fc.array(pieces, { maxLength: 12 }).map((all) => all.join(""));
const share = fc.double({ min: 0, max: 1, noNaN: true });
const positionIn = (note: NoteText, fraction: number): Position => {
  const line = Math.min(lineCount(note) - 1, Math.floor(fraction * lineCount(note)));
  const text = lineText(note, line);
  const column = Math.round(((fraction * lineCount(note)) % 1) * text.length);
  // Never between the two halves of one character.
  return { line, column: /[\uDC00-\uDFFF]/u.test(text.charAt(column)) ? column - 1 : column };
};
const isIn = (note: NoteText, { line, column }: Position): boolean =>
  line >= 0 && line < lineCount(note) && column >= 0 && column <= lineText(note, line).length;
/** The text of `note` before `position`, and after it. */
const around = (note: NoteText, { line, column }: Position): readonly [string, string] => {
  const text = note.lines.map((each) => each.text).join("\n");
  const at = note.lines.slice(0, line).reduce((sum, each) => sum + each.text.length + 1, column);
  return [text.slice(0, at), text.slice(at)];
};

test("wherever one types, a caret in the other keeps the text on both sides that is still there", () => {
  fc.assert(
    fc.property(someText, share, share, share, someText, (text, from, to, other, typed) => {
      const { content, left, right } = two(text);
      const note = content.note();
      const selection = { anchor: positionIn(note, from), focus: positionIn(note, to) };
      const position = positionIn(note, other);
      left.select(selection);
      right.select({ anchor: position, focus: position });
      left.type(typed);
      const after = right.note();
      const moved = right.selection().focus;
      expect(isIn(after, moved)).toBe(true);
      const [start, end] = [selection.anchor, selection.focus].toSorted(
        (a, b) => a.line - b.line || a.column - b.column,
      );
      const [had, rest] = around(note, position);
      const [has, remains] = around(after, moved);
      const isBefore = start !== undefined && had.length <= around(note, start)[0].length;
      const isAfter = end !== undefined && rest.length < around(note, end)[1].length;
      expect(!isBefore || has === had).toBe(true);
      expect(isBefore || !isAfter || remains === rest).toBe(true);
    }),
    { numRuns: 500 },
  );
});

type Step =
  | { readonly kind: "select"; readonly from: number; readonly to: number }
  | { readonly kind: "do"; readonly intent: EditIntent }
  | { readonly kind: "undo" | "redo" | "commit" | "outside" }
  | { readonly kind: "compose"; readonly text: string };
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant("select" as const), from: share, to: share }),
  fc.record({
    kind: fc.constant("do" as const),
    intent: fc.oneof(
      someText.map((text): EditIntent => ({ _tag: "InsertText", text })),
      fc.constantFrom<EditIntent>(
        { _tag: "DeleteBackward" },
        { _tag: "DeleteForward" },
        { _tag: "InsertLineBreak" },
        { _tag: "IndentItem" },
        { _tag: "ToggleTask", line: 0 },
      ),
    ),
  }),
  fc.record({ kind: fc.constantFrom("undo" as const, "redo", "commit", "outside") }),
  fc.record({ kind: fc.constant("compose" as const), text: someText }),
);

test("whatever is done in two views, in any order, both have the one text, and undoing gives all of it back", () => {
  fc.assert(
    fc.property(
      someText,
      fc.array(fc.tuple(fc.boolean(), step), { maxLength: 30 }),
      (text, steps) => {
        const { content, left, right } = two(text);
        const start = content.text();
        const agree = () => {
          for (const view of [left, right]) {
            expect(view.text()).toBe(content.text());
            expect(isIn(view.note(), view.selection().anchor)).toBe(true);
            expect(isIn(view.note(), view.selection().focus)).toBe(true);
          }
        };
        /** Whether something is being composed, in the one with the focus. */
        let composing: typeof left | undefined;
        for (const [inLeft, one] of steps) {
          const [view, other] = inLeft ? [left, right] : [right, left];
          if (one.kind === "compose") {
            // The focus goes where someone composes, and ends what was composed elsewhere.
            other.focus(false);
            view.focus(true);
            view.compose(one.text);
            composing = view;
          } else if (one.kind === "commit") {
            composing?.commit();
            composing = undefined;
          } else if (one.kind === "outside") {
            content.replace((now) =>
              now.startsWith("a") ? [{ line: 0, from: 0, to: 1, text: "bb" }] : [],
            );
          } else if (view !== composing) {
            if (one.kind === "select") {
              view.select({
                anchor: positionIn(view.note(), one.from),
                focus: positionIn(view.note(), one.to),
              });
            } else if (one.kind === "do") view.do(one.intent);
            else view[one.kind]();
          }
          agree();
        }
        composing?.commit();
        agree();
        const end = content.text();
        const all = Array.from({ length: 100 }, (_, index) => (index % 2 === 0 ? left : right));
        for (const view of all) view.undo();
        // What was replaced from outside is so in all there is to undo to, too.
        const replaced = steps.some(([, one]) => one.kind === "outside");
        expect(content.text()).toBe(replaced ? start.replace(/^a/, "bb") : start);
        for (const view of all) view.redo();
        // A redo not made when something was typed after an undo is gone, as ever.
        const undone = steps.some(([, one]) => one.kind === "undo");
        expect(undone || content.text() === end).toBe(true);
        agree();
      },
    ),
  );
});

test("a link rewritten moves the caret of each with its text", () => {
  const { content, left, right } = two("見[[舊]]，又[[舊]]完");
  left.select(caret(0, 11));
  right.select(caret(0, 6));
  content.replace(() => [
    { line: 0, from: 3, to: 4, text: "新的" },
    { line: 0, from: 10, to: 11, text: "新的" },
  ]);
  expect(content.text()).toBe("見[[新的]]，又[[新的]]完");
  expect(left.caret()).toBe("0:13");
  expect(right.caret()).toBe("0:7");
});

describe("the title typed above the text", () => {
  const NOTE = "---\ntitle: '舊的' # 暫定\n---\n內文";

  test("is in the text as it is typed, and is taken back at once, in its turn", () => {
    const { content, left, right } = two(NOTE);
    left.focus(false);
    left.select(caret(3, 2));
    right.select(caret(1, 14));
    left.type("一");
    const title = content.editTitle();
    title.set("新");
    title.set("新的");
    title.set("新的：上");
    title.end();
    expect(left.text()).toBe("---\ntitle: 新的：上 # 暫定\n---\n內文一");
    expect(right.text()).toBe(left.text());
    expect(left.caret()).toBe("3:3");
    expect(right.caret()).toBe("1:14");
    left.type("二");
    left.undo();
    expect(left.text()).toBe("---\ntitle: 新的：上 # 暫定\n---\n內文一");
    left.undo();
    expect(left.text()).toBe("---\ntitle: '舊的' # 暫定\n---\n內文一");
    left.redo();
    expect(left.text()).toBe("---\ntitle: 新的：上 # 暫定\n---\n內文一");
  });

  test("typed another time is a step of its own", () => {
    const { content, left } = two(NOTE);
    for (const typed of ["一", "二"]) {
      const title = content.editTitle();
      title.set(typed);
      title.end();
    }
    left.undo();
    expect(left.text()).toBe("---\ntitle: 一 # 暫定\n---\n內文");
  });

  test("given up is as it was, to the byte, with nothing to undo", () => {
    const { content, left } = two(NOTE);
    const title = content.editTitle();
    title.set("新的");
    title.revert();
    expect(content.text()).toBe(NOTE);
    // Emptied and typed again.
    title.set("又一個");
    title.revert();
    title.end();
    expect(content.text()).toBe(NOTE);
    left.undo();
    expect(content.text()).toBe(NOTE);
    expect(content.history().undo).toHaveLength(0);
  });

  test("as it is changes nothing, and a note without one stays as it is", () => {
    const { content } = two(NOTE);
    content.editTitle().set("舊的");
    expect(content.text()).toBe(NOTE);
    const without = two("內文").content;
    without.editTitle().set("新的");
    expect(without.text()).toBe("內文");
  });

  test("waits for what is composed in the text", () => {
    const { content, left } = two(NOTE);
    left.select(caret(3, 2));
    left.compose("注");
    content.editTitle().set("新的");
    expect(content.text()).toBe(NOTE);
    left.commit();
    expect(content.text()).toBe("---\ntitle: 新的 # 暫定\n---\n內文注");
  });
});
