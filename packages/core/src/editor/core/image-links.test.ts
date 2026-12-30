import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  applyEditIntent,
  caret,
  createNoteContent,
  createState,
  type EditIntent,
  editKindOf,
  type ImageLinkFates,
  serializeNoteText,
  tablesOf,
} from "./index.ts";

/** `marked` with `embeds` put where its `¦` is, or in place of what is between two; `drawn` tells whether its tables are. */
const placed = (marked: string, embeds = ["![[a.png]]"], drawn = true): string => {
  const at = marked.split("¦").slice(0, -1);
  const positions = at.map((_, index) => {
    const lines = at
      .slice(0, index + 1)
      .join("")
      .split("\n");
    return { line: lines.length - 1, column: lines.at(-1)?.length ?? 0 };
  });
  const [anchor = { line: 0, column: 0 }, focus = anchor] = positions;
  const state = createState(marked.replaceAll("¦", ""), { anchor, focus });
  const { state: now } = applyEditIntent(
    state,
    { _tag: "InsertImages", embeds },
    drawn ? tablesOf(state.note) : [],
  );
  const lines = serializeNoteText(now.note).split("\n");
  const { line, column } = now.selection.focus;
  return lines
    .with(line, `${lines[line]?.slice(0, column)}¦${lines[line]?.slice(column)}`)
    .join("\n");
};

describe("images put in a note", () => {
  test.each([
    ["an empty note", "¦", "![[a.png]]¦"],
    ["a blank line", "a\n¦\nb", "a\n![[a.png]]¦\nb"],
    ["a line with text", "a¦b\nc", "ab\n![[a.png]]¦\nc"],
    ["the last line", "ab¦", "ab\n![[a.png]]¦"],
    ["a heading", "# 標¦題\n\n文", "# 標題\n![[a.png]]¦\n\n文"],
    ["a list item", "- 甲¦乙\n- 丙", "- 甲乙\n  ![[a.png]]¦\n- 丙"],
    ["a numbered one, indented", "1. x\n   10. 甲¦", "1. x\n   10. 甲\n       ![[a.png]]¦"],
    ["an empty list item", "- ¦", "- ![[a.png]]¦"],
    ["a task", "- [ ] 買票¦", "- [ ] 買票\n  ![[a.png]]¦"],
    ["what continues an item", "- 甲\n  乙¦", "- 甲\n  乙\n  ![[a.png]]¦"],
    ["a quote", "> 甲¦\n\n乙", "> 甲\n> ![[a.png]]¦\n\n乙"],
    ["an empty line of a quote", "> 甲\n>¦\n> 乙", "> 甲\n> ![[a.png]]¦\n> 乙"],
    ["a callout's title", "> [!note]¦ 題\n> 文", "> [!note] 題\n> ![[a.png]]¦\n> 文"],
    ["a list in a quote", "> - 甲¦", "> - 甲\n>   ![[a.png]]¦"],
    ["a code block", "```\na¦\n```\nb", "```\na\n```\n![[a.png]]¦\nb"],
    [
      "a code block in a list item",
      "- 甲\n  ```\n  a¦\n  ```\n  乙",
      "- 甲\n  ```\n  a\n  ```\n  ![[a.png]]¦\n  乙",
    ],
    ["the frontmatter", "---\na: ¦1\n---\nb", "---\na: 1\n---\n![[a.png]]¦\nb"],
    ["a selection", "a¦b\nc¦d", "ad\n![[a.png]]¦"],
    ["a selected line", "a\n¦bc¦\nd", "a\n![[a.png]]¦\nd"],
  ])("%s", (_, before, after) => {
    expect(placed(before)).toBe(after);
  });

  test("several take a line each", () => {
    const three = ["![[a.png]]", "![[b.png]]", "![[c.png]]"];
    expect(placed("¦\n尾", three)).toBe("![[a.png]]\n![[b.png]]\n![[c.png]]¦\n尾");
    expect(placed("- ¦", three)).toBe("- ![[a.png]]\n  ![[b.png]]\n  ![[c.png]]¦");
    expect(placed("> 甲¦", three)).toBe("> 甲\n> ![[a.png]]\n> ![[b.png]]\n> ![[c.png]]¦");
  });

  test("in a table they go in the cell, after what is there", () => {
    const table = (cell: string) => `| 甲 | 乙 |\n| --- | --- |\n| ${cell} | 1 |`;
    expect(placed(table("x¦y"))).toBe(table("xy ![[a.png]]¦"));
    expect(placed(table("¦x¦"))).toBe(table("![[a.png]]¦"));
    expect(placed("| 甲 | 乙 |\n| --- | --- |\n|  | ¦1 |", ["![[a.png]]", "![[b.png]]"])).toBe(
      "| 甲 | 乙 |\n| --- | --- |\n|  | 1 ![[a.png]] ![[b.png]]¦ |",
    );
    // As source, a line in it would cut it in two.
    expect(placed(`${table("x¦")}\n尾`, undefined, false)).toBe(`${table("x")}\n![[a.png]]¦\n尾`);
  });

  test("the note keeps its line endings, and a task line its task", () => {
    const state = createState("- [ ] 買票 ^t-1\r\nb", caret(0, 8));
    const { note } = applyEditIntent(state, {
      _tag: "InsertImages",
      embeds: ["![[a.png]]"],
    }).state;
    expect(serializeNoteText(note)).toBe("- [ ] 買票 ^t-1\r\n  ![[a.png]]\r\nb");
  });
});

/** A note with a view that edits it. */
const edited = (text: string, line = 0, column = 0) => {
  const content = createNoteContent(text);
  let state = { note: content.note(), selection: caret(line, column) };
  const view = content.show({
    selection: () => state.selection,
    typingLine: () => undefined,
    finishComposing: () => undefined,
    follow: ({ note, selection }) => (state = { note, selection }),
  });
  let at = 0;
  const move = (way: "undo" | "redo") => {
    const moved = view[way]();
    if (moved === undefined) return false;
    ({ state } = moved);
    view.tell();
    return true;
  };
  return {
    content,
    text: content.text,
    at: () => `${state.selection.focus.line}:${state.selection.focus.column}`,
    do: (intent: EditIntent) => {
      const edit = applyEditIntent(state, intent, tablesOf(state.note));
      view.record(state, edit, editKindOf(intent), (at += 5000));
      ({ state } = edit);
      view.tell();
    },
    select: (to: number, toColumn: number) =>
      (state = { ...state, selection: caret(to, toColumn) }),
    undo: () => move("undo"),
    redo: () => move("redo"),
  };
};

const images = (...names: string[]): EditIntent => ({
  _tag: "InsertImages",
  embeds: names.map((name) => `![[${name}]]`),
});
const typing = (text: string): EditIntent => ({ _tag: "InsertText", text });
const gone = { gone: true, keepsLine: false } as const;

describe("images stored under another name, or not at all", () => {
  test("three put in together are undone in one step", () => {
    const note = edited("a", 0, 1);
    note.do(images("a.png", "b.png", "c.png"));
    expect(note.text()).toBe("a\n![[a.png]]\n![[b.png]]\n![[c.png]]");
    note.undo();
    expect(note.text()).toBe("a");
  });

  test("another name takes the place of the first one, also in what is undone and redone", () => {
    const note = edited("a", 0, 1);
    note.do(images("a.png", "b.png"));
    note.do(typing("下"));
    note.content.settleImageLinks(new Map([["a.png", { to: "a 2.png" }]]));
    expect(note.text()).toBe("a\n![[a 2.png]]\n![[b.png]]下");
    expect(note.at()).toBe("2:11");
    note.undo();
    expect(note.text()).toBe("a\n![[a 2.png]]\n![[b.png]]");
    note.undo();
    note.redo();
    expect(note.text()).toBe("a\n![[a 2.png]]\n![[b.png]]");
  });

  test("two that swap names do not end up as one", () => {
    const note = edited("");
    note.do(images("a.png", "b.png"));
    note.content.settleImageLinks(
      new Map([
        ["a.png", { to: "b.png" }],
        ["b.png", { to: "c.png" }],
      ]),
    );
    expect(note.text()).toBe("![[b.png]]\n![[c.png]]");
  });

  test("one given a size meanwhile is renamed too", () => {
    const note = edited("![[a.png|300]] [[a.png#x]] ![[a.pngx]]");
    note.content.settleImageLinks(new Map([["a.png", { to: "圖/a.png" }]]));
    expect(note.text()).toBe("![[圖/a.png|300]] [[圖/a.png#x]] ![[a.pngx]]");
  });

  test("the line of one not stored goes, and no undo brings it back", () => {
    const note = edited("a\nb", 0, 1);
    note.do(typing("1"));
    note.do(images("a.png"));
    note.select(2, 1);
    note.do(typing("2"));
    note.content.settleImageLinks(new Map([["a.png", gone]]));
    expect(note.text()).toBe("a1\nb2");
    expect(note.at()).toBe("1:2");
    const seen = [];
    while (note.undo()) seen.push(note.text());
    // The step that put it in is no step any more.
    expect(seen).toEqual(["a1\nb", "a\nb"]);
    while (note.redo()) seen.push(note.text());
    expect(seen.slice(2)).toEqual(["a1\nb", "a1\nb2"]);
  });

  test("undone before it failed, redoing does not bring it back either", () => {
    const note = edited("a", 0, 1);
    note.do(images("a.png"));
    note.undo();
    note.content.settleImageLinks(new Map([["a.png", gone]]));
    expect(note.redo()).toBe(false);
    expect(note.text()).toBe("a");
  });

  test.each([
    ["a blank line stays, as it was there", "a\n\nb", 1, 0],
    ["a list item stays", "- ", 0, 2],
    ["a table's cell stays", "| x | y |\n| - | - |\n| 1 | 2 |", 2, 3],
    ["the last line's ending is as it was", "a\nb", 1, 1],
    ["the ending of a file's last line too", "a\n", 0, 1],
  ])("%s", (_, text, line, column) => {
    const note = edited(text, line, column);
    note.do(images("a.png"));
    expect(note.text()).toContain("![[a.png]]");
    const keepsLine = text.split("\n")[line] === "";
    note.content.settleImageLinks(new Map([["a.png", { gone: true, keepsLine }]]));
    expect(note.text()).toBe(text);
  });

  test("one changed since stays", () => {
    const note = edited("![[a.png|300]] [[a.png]]");
    note.content.settleImageLinks(new Map([["a.png", gone]]));
    expect(note.text()).toBe("![[a.png|300]] [[a.png]]");
  });

  test("whatever is done around it, undoing and redoing never shows it again", () => {
    const step = fc.oneof(
      fc.constant(images("a.png")),
      fc.constant(images("b.png", "a.png")),
      fc.constantFrom("x", "\n", "- ", "> ").map(typing),
      fc.constant<EditIntent>({ _tag: "DeleteBackward" }),
      fc.constant<EditIntent>({ _tag: "InsertLineBreak" }),
    );
    const where = fc.record({ line: fc.nat(6), column: fc.nat(6), step });
    fc.assert(
      fc.property(fc.array(where, { maxLength: 8 }), fc.nat(4), (steps, undone) => {
        const note = edited("甲\n\n- 乙");
        for (const { line, column, step: intent } of steps) {
          const lines = note.content.note().lines;
          const on = Math.min(line, lines.length - 1);
          note.select(on, Math.min(column, lines[on]?.text.length ?? 0));
          note.do(intent);
        }
        for (let count = 0; count < undone; count++) note.undo();
        const fates: ImageLinkFates = new Map([["a.png", gone]]);
        note.content.settleImageLinks(fates);
        const settled = note.text();
        while (note.undo()) expect(note.text()).not.toContain("![[a.png]]");
        expect(note.text()).toBe("甲\n\n- 乙");
        while (note.redo()) expect(note.text()).not.toContain("![[a.png]]");
        while (note.text() !== settled && note.undo());
        expect(note.text()).toBe(settled);
      }),
    );
  });
});
