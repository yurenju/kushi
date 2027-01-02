import { panic } from "../../lib/result/index.ts";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  applyEditIntent,
  caret,
  createKeptHistories,
  createNoteContent,
  createState,
  type EditIntent,
  editKindOf,
  imageEmbedsOn,
  type NoteContent,
  type NoteText,
  type RemovalStep,
  type Selection,
  serializeNoteText,
  withoutImage,
} from "./index.ts";
import { notePath } from "../../core/vault/vault-contract.ts";

/** `text` without its image `index` on the first line that has one that many. */
const removed = (text: string, index = 0): string => {
  const { note } = createState(text);
  const line = note.lines.findIndex((_, each) => imageEmbedsOn(note, each)[index] !== undefined);
  return serializeNoteText(withoutImage(note, { line, index }));
};

describe("an image taken out of a note", () => {
  test.each([
    ["alone on its line", "甲\n![[a.png]]\n乙", "甲\n乙"],
    ["alone, blank lines around it", "甲\n\n![[a.png]]\n\n乙", "甲\n\n\n乙"],
    ["the only line", "![[a.png]]", ""],
    ["the last line", "甲\n![[a.png]]", "甲"],
    ["the last line, which ends", "甲\n![[a.png]]\n", "甲\n"],
    ["of a given size", "甲\n![[a.png|300]]\n乙", "甲\n乙"],
    ["written as Markdown", "甲\n![河](a.png)\n乙", "甲\n乙"],
    ["a web image", "甲\n![河](https://a.example/b.png)\n乙", "甲\n乙"],
    ["indented, spaces after it", "甲\n  ![[a.png]] \n乙", "甲\n乙"],
    ["text before", "甲 ![[a.png]]\n乙", "甲\n乙"],
    ["text after", "![[a.png]] 甲", "甲"],
    ["text around", "甲 ![[a.png]] 乙", "甲 乙"],
    ["text right around", "甲![[a.png]]乙", "甲乙"],
    ["in an item", "- 甲\n  ![[a.png]]\n- 乙", "- 甲\n- 乙"],
    ["all of an item", "- 甲\n- ![[a.png]]\n- 乙", "- 甲\n- 乙"],
    ["an item with others under it", "- ![[a.png]]\n  - 乙", "- \n  - 乙"],
    ["an item with text under it", "- ![[a.png]]\n  乙", "- \n  乙"],
    ["an item with text under it after a blank line", "- ![[a.png]]\n\n  乙", "- \n\n  乙"],
    ["an item, a blank line after it", "- ![[a.png]]\n\n乙", "\n乙"],
    ["all of a task", "- [ ] ![[a.png]]\n- 乙", "- [ ] \n- 乙"],
    ["in a quote", "> 甲\n> ![[a.png]]\n> 乙", "> 甲\n> 乙"],
    ["in a list in a quote", "> - 甲\n>   ![[a.png]]", "> - 甲"],
    ["in a heading", "# ![[a.png]] 甲", "# 甲"],
    ["all of a heading", "# ![[a.png]]\n甲", "甲"],
    [
      "in a table",
      "| 甲 | 乙 |\n| --- | --- |\n| ![[a.png]] | 1 |",
      "| 甲 | 乙 |\n| --- | --- |\n|  | 1 |",
    ],
    [
      "in a table, with text",
      "| 甲 | 乙 |\n| --- | --- |\n| x ![[a.png]] | 1 |",
      "| 甲 | 乙 |\n| --- | --- |\n| x | 1 |",
    ],
    ["lines that end as on Windows", "甲\r\n![[a.png]]\r\n乙\r\n", "甲\r\n乙\r\n"],
  ])("%s", (_, before, after) => {
    expect(removed(before)).toBe(after);
  });

  test("of two on a line, only the one asked for", () => {
    expect(removed("![[a.png]] ![[a.png]] 甲", 1)).toBe("![[a.png]] 甲");
    expect(removed("![[a.png]] ![[b.png]]", 0)).toBe("![[b.png]]");
  });
});

/** A content with one view, as the app has it. */
const shown = (text: string, kept?: Parameters<typeof createNoteContent>[1]) => {
  const content = createNoteContent(text, kept);
  let selection: Selection = caret(0, 0);
  const view = content.show({
    selection: () => selection,
    typingLine: () => undefined,
    finishComposing: () => {},
    follow: (change) => {
      ({ selection } = change);
    },
  });
  const edit = (intent: EditIntent) => {
    const before = { note: content.note(), selection };
    const made = applyEditIntent(before, intent);
    view.record(before, made, editKindOf(intent), 0);
    ({ selection } = made.state);
    view.tell();
  };
  const move = (way: "undo" | "redo") => {
    const made = view[way]();
    if (made !== undefined) ({ selection } = made.state);
    view.tell();
    return made !== undefined;
  };
  return {
    content,
    edit,
    at: (line: number, column: number) => {
      selection = caret(line, column);
    },
    type: (typed: string) => edit({ _tag: "Paste", text: typed }),
    undo: () => move("undo"),
    redo: () => move("redo"),
    selection: () => selection,
  };
};

/** A step that answers as told, and counts how often the image was taken out again. */
const stepThat = (answer: ReturnType<RemovalStep["undo"]>) => {
  const step = { answer, again: 0, undo: () => step.answer, redone: () => void (step.again += 1) };
  return step;
};

const remove = (content: NoteContent, line: number, step: RemovalStep, index = 0) => {
  return content.removeImage(content.note(), { line, index }, step) ?? panic("no image there");
};

describe("taken out of a note being edited", () => {
  test("is one undo step, and made again", () => {
    const { content, type, undo, redo } = shown("![[a.png]]\n甲");
    const step = stepThat("now");
    type("x");
    remove(content, 0, step);
    expect(content.text()).toBe("x\n甲");
    undo();
    expect(content.text()).toBe("x![[a.png]]\n甲");
    redo();
    expect(content.text()).toBe("x\n甲");
    expect(step.again).toBe(1);
    undo();
    undo();
    expect(content.text()).toBe("![[a.png]]\n甲");
  });

  test("the caret stays with its text", () => {
    const { content, at, selection } = shown("![[a.png]]\n甲乙");
    at(1, 1);
    const step = stepThat("now");
    const taken = remove(content, 0, step);
    expect(selection()).toEqual(caret(0, 1));
    content.putImageBack(step, taken);
    expect(selection()).toEqual(caret(1, 1));
  });

  test("it is the one asked for, wherever it is by then", () => {
    const { content, at, type } = shown("![[a.png]]\n甲\n![[a.png]]");
    const asked = content.note();
    at(0, 0);
    type("新\n");
    expect(content.removeImage(asked, { line: 2, index: 0 }, stepThat("now"))).toBeDefined();
    expect(content.text()).toBe("新\n![[a.png]]\n甲");
  });

  test("nothing is taken out when it is gone by then", () => {
    const { content } = shown("![[a.png]]\n![[b.png]]");
    const asked = content.note();
    content.replaceAll("![[b.png]]");
    expect(content.removeImage(asked, { line: 0, index: 0 }, stepThat("now"))).toBeUndefined();
    expect(content.text()).toBe("![[b.png]]");
  });

  test("nor is another written the same, when it is the one that is gone", () => {
    const { content } = shown("![[a.png]]\n甲\n![[a.png]]");
    const asked = content.note();
    content.replaceAll("甲\n![[a.png]]");
    expect(content.removeImage(asked, { line: 0, index: 0 }, stepThat("now"))).toBeUndefined();
    expect(content.text()).toBe("甲\n![[a.png]]");
  });

  test("while its file comes back nothing is undone; then the image is", () => {
    const { content, type, undo, redo } = shown("![[a.png]]\n甲");
    type("x\n");
    const step = stepThat("waits");
    const taken = remove(content, 1, step);
    expect(undo()).toBe(false);
    expect(undo()).toBe(false);
    expect(content.text()).toBe("x\n甲");
    content.putImageBack(step, taken);
    content.putImageBack(step, taken);
    expect(content.text()).toBe("x\n![[a.png]]\n甲");
    redo();
    expect(content.text()).toBe("x\n甲");
    expect(step.again).toBe(1);
  });

  test("with its file gone, undoing goes on to what was done before, the image staying out", () => {
    const { content, at, type, undo, redo } = shown("甲\n![[a.png]]\n乙");
    at(2, 1);
    type("一");
    at(0, 1);
    type("二");
    const step = stepThat("gone");
    remove(content, 1, step);
    undo();
    expect(content.text()).toBe("甲\n乙一");
    undo();
    expect(content.text()).toBe("甲\n乙");
    expect(undo()).toBe(false);
    redo();
    redo();
    expect(content.text()).toBe("甲二\n乙一");
    expect(redo()).toBe(false);
    expect(step.again).toBe(0);
  });

  test("with its file gone under a new name, undoing leaves it out as well", () => {
    const { content, at, type, undo } = shown("甲 ![[a.png]] ![[c.png]]\n乙");
    at(1, 1);
    type("一");
    remove(content, 0, stepThat("gone"));
    content.replace((text) =>
      text.includes("a.png") ? [{ line: 0, from: 5, to: 10, text: "b.png" }] : [],
    );
    undo();
    expect(content.text()).toBe("甲 ![[c.png]]\n乙");
  });

  test("put back in a version that has it, it is there once", () => {
    const { content } = shown("甲\n![[a.png]]\n![[a.png]]");
    const step = stepThat("waits");
    const taken = remove(content, 1, step);
    content.replaceAll("甲二\n![[a.png]]\n![[a.png]]");
    content.putImageBack(step, taken);
    expect(content.text()).toBe("甲二\n![[a.png]]\n![[a.png]]");
    content.replaceAll("甲二\n![[a.png]]");
    content.putImageBack(step, taken);
    expect(content.text()).toBe("甲二\n![[a.png]]\n![[a.png]]");
  });

  test("put back out of turn, what was typed since stays, undone and made again as ever", () => {
    const { content, at, type, undo, redo } = shown("甲\n![[a.png]]\n乙");
    at(0, 1);
    type("零");
    const step = stepThat("waits");
    const taken = remove(content, 1, step);
    type("一\n新");
    at(2, 1);
    type("二");
    type("三");
    undo();
    content.putImageBack(step, taken);
    expect(content.text()).toBe("甲零一\n新\n![[a.png]]\n乙二");
    redo();
    expect(content.text()).toBe("甲零一\n新\n![[a.png]]\n乙二三");
    for (let index = 0; index < 3; index += 1) undo();
    expect(content.text()).toBe("甲零\n![[a.png]]\n乙");
    undo();
    expect(content.text()).toBe("甲\n![[a.png]]\n乙");
    expect(undo()).toBe(false);
  });

  test("put back amid text that was typed beside it", () => {
    const { content, at, type, undo } = shown("甲 ![[a.png]] 乙");
    const step = stepThat("waits");
    const taken = remove(content, 0, step);
    at(0, 3);
    type("丙");
    at(0, 0);
    type("丁");
    content.putImageBack(step, taken);
    expect(content.text()).toBe("丁甲 ![[a.png]] 乙丙");
    undo();
    undo();
    expect(content.text()).toBe("甲 ![[a.png]] 乙");
  });

  test("put back in another version of the note, it is near where it was, not in a table or a code block", () => {
    const { content, undo } = shown("頭\n甲\n![[a.png|300]]\n乙");
    const step = stepThat("waits");
    const taken = remove(content, 2, step);
    content.replaceAll("新\n頭\n甲\n丙\n乙");
    content.putImageBack(step, taken);
    expect(content.text()).toBe("新\n頭\n甲\n![[a.png|300]]\n丙\n乙");
    undo();
    expect(content.text()).toBe("新\n頭\n甲\n丙\n乙");
    content.replaceAll("x\n```\n碼\n碼\n```\n尾");
    content.putImageBack(step, taken);
    expect(content.text()).toBe("x\n```\n碼\n碼\n```\n![[a.png|300]]\n尾");
  });
});

describe("a note closed meanwhile", () => {
  const A = notePath("甲.md");

  test("gets its image back with its history", () => {
    const kept = createKeptHistories();
    const { content, type } = shown("甲\n![[a.png]]");
    const step = stepThat("waits");
    const taken = remove(content, 1, step);
    type("一");
    kept.keep(A, content.text(), content.history());
    const { text, written } = kept.putImageBack(A, content.text(), step, taken);
    written();
    expect(text).toBe("一甲\n![[a.png]]");
    const again = shown(text, kept.take(A, text));
    again.undo();
    expect(again.content.text()).toBe("甲\n![[a.png]]");
    expect(again.undo()).toBe(false);
  });

  test("or only the image, when another wrote it", () => {
    const kept = createKeptHistories();
    const { content } = shown("甲\n![[a.png]]");
    const step = stepThat("waits");
    const taken = remove(content, 1, step);
    kept.keep(A, content.text(), content.history());
    expect(kept.putImageBack(A, "甲\n別處", step, taken).text).toBe("甲\n![[a.png]]\n別處");
  });
});

/** Each of what is done after taking it out: text put at a place, a line gone, or an undo. */
const doings = fc.array(
  fc.oneof(
    fc.record({
      line: fc.nat(8),
      column: fc.nat(6),
      text: fc.constantFrom("字", "x\ny", "\n", "- "),
    }),
    fc.record({ line: fc.nat(8), column: fc.nat(6), text: fc.constant(undefined) }),
    fc.constantFrom("undo" as const, "redo" as const),
  ),
  { maxLength: 12 },
);

test("put back at any time, all there is to undo and redo holds together", () => {
  const notes = fc.constantFrom(
    "甲\n![[a.png]]\n乙\n丙",
    "甲 ![[a.png]] 乙\n丙",
    "![[a.png]]",
    "- 甲\n- ![[a.png]]\n\n丙",
    "甲\n![[a.png]]",
  );
  fc.assert(
    fc.property(notes, doings, (text, done) => {
      const { content, at, type, edit, undo, redo } = shown(text);
      const step = stepThat("now");
      const line = content.note().lines.findIndex((each) => each.text.includes("![["));
      const taken = remove(content, line, step);
      for (const each of done) {
        if (each === "redo") redo();
        else if (each === "undo") {
          if (content.history().undo.length > 1) undo();
        } else {
          const where = Math.min(each.line, content.note().lines.length - 1);
          at(where, Math.min(each.column, content.note().lines[where]?.text.length ?? 0));
          if (each.text === undefined) edit({ _tag: "DeleteBackward" });
          else type(each.text);
        }
      }
      const without = content.text();
      content.putImageBack(step, taken);
      const back = content.text();
      expect(back.split("![[a.png]]")).toHaveLength(2);
      const gone = back.replace("![[a.png]]", "");
      expect(gone.replaceAll(/[\s-]/gu, "")).toBe(without.replaceAll(/[\s-]/gu, ""));
      // Each step begins where the one before it ends.
      const { undo: steps, redo: undone } = content.history();
      const all = [...steps, ...undone.toReversed()];
      for (const [index, { before, after, change }] of all.entries()) {
        const next = all[index + 1]?.before ?? after;
        expect(serializeNoteText(next.note)).toBe(serializeNoteText(after.note));
        const linesOf = (note: NoteText) => note.lines.map((each) => each.text + each.ending);
        const [was, now] = [linesOf(before.note), linesOf(after.note)];
        const changed = now.slice(change.from, change.from + change.inserted);
        expect(was.toSpliced(change.from, change.removed, ...changed)).toEqual(now);
      }
      while (undo());
      expect(content.text()).toBe(text);
    }),
  );
});
