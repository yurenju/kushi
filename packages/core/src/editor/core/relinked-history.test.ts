// What undoing and redoing give once a move rewrote the links of a note, and
// what something done outside the note is among its undo steps.
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { filesAfterMoves, vaultFilesOf } from "../../core/links/index.ts";
import { treeOf } from "../../core/links/testing.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import {
  applyEditIntent,
  caret,
  type ContentView,
  createKeptHistories,
  createNoteContent,
  type EditIntent,
  editKindOf,
  type EditorState,
  linkReplacements,
  type OutsideStep,
  rewriteLinks,
  serializeNoteText,
} from "./index.ts";

const before = vaultFilesOf(treeOf(["筆記.md", "圖/舊.png", "想法.md"]));
const moves = new Map([
  [notePath("圖/舊.png"), notePath("圖/新的.png")],
  [notePath("想法.md"), notePath("深/靈感.md")],
]);
const plan = { before, after: filesAfterMoves(before, moves), moves };
const AT = notePath("筆記.md");
const inNote = (text: string) => linkReplacements(plan, AT, text);
/** `text` as the move rewrites it in a file. */
const relinked = (text: string) => rewriteLinks(plan, [{ path: AT, text }])[0]?.text ?? text;

const edited = (text: string, kept?: Parameters<typeof createNoteContent>[1]) => {
  const content = createNoteContent(text, kept);
  let state: EditorState = { note: content.note(), selection: caret(0, 0) };
  const drawn: ContentView = {
    selection: () => state.selection,
    typingLine: () => undefined,
    finishComposing: () => undefined,
    // As the editor does: only the lines said to change are drawn.
    follow: ({ note, selection }) => (state = { note, selection }),
  };
  const view = content.show(drawn);
  let at = 0;
  const move = (way: "undo" | "redo") => {
    const was = state.note.lines;
    const moved = view[way]();
    if (moved === undefined) return false;
    ({ state } = moved);
    const { from, removed, inserted } = moved.change;
    const lines = was.toSpliced(from, removed, ...state.note.lines.slice(from, from + inserted));
    expect(lines.map((line) => line.text)).toEqual(state.note.lines.map((line) => line.text));
    view.tell();
    return true;
  };
  return {
    content,
    text: content.text,
    selection: () => state.selection,
    select: (line: number, column: number) => {
      const on = Math.min(line, state.note.lines.length - 1);
      const to = Math.min(column, state.note.lines[on]?.text.length ?? 0);
      state = { ...state, selection: caret(on, to) };
    },
    do: (intent: EditIntent) => {
      const edit = applyEditIntent(state, intent);
      view.record(state, edit, editKindOf(intent), (at += 5000));
      ({ state } = edit);
      view.tell();
    },
    type: (typed: string) => {
      const edit = applyEditIntent(state, { _tag: "InsertText", text: typed });
      view.record(state, edit, "alone", (at += 5000));
      ({ state } = edit);
      view.tell();
    },
    undo: () => move("undo"),
    redo: () => move("redo"),
  };
};

describe("links rewritten in a note and its undo history", () => {
  test("a rename alone leaves nothing to undo", () => {
    const note = edited("見 [[想法]]");
    note.content.replace(inNote);
    expect(note.text()).toBe("見 [[靈感]]");
    expect(note.undo()).toBe(false);
    expect(note.text()).toBe("見 [[靈感]]");
  });

  test("a link taken out and undone, or typed and redone, is to where the file is now", () => {
    const note = edited("![[舊.png|300]]");
    note.do({ _tag: "InsertText", text: "前" });
    note.do({ _tag: "Paste", text: "[說](圖/舊.png)" });
    note.undo();
    note.content.replace(inNote);
    expect(note.text()).toBe("前![[新的.png|300]]");
    note.redo();
    expect(note.text()).toBe("前[說](圖/新的.png)![[新的.png|300]]");
    note.undo();
    note.undo();
    expect(note.text()).toBe("![[新的.png|300]]");
  });

  test("what is code in one state and a link in the next is drawn as it is in each", () => {
    const note = edited("前\n[[想法]]\n```");
    note.type("```\n");
    note.content.replace(inNote);
    expect(note.text()).toBe("```\n前\n[[想法]]\n```");
    note.undo();
    expect(note.text()).toBe("前\n[[靈感]]\n```");
    note.redo();
    expect(note.text()).toBe("```\n前\n[[想法]]\n```");
  });

  test("a step that comes to nothing by it is no step any more", () => {
    const note = edited("[[想法]]");
    note.type("新");
    note.select(0, 3);
    for (let each = 0; each < 2; each++) note.do({ _tag: "DeleteForward" });
    note.type("靈感");
    note.content.replace(inNote);
    expect(note.text()).toBe("新[[靈感]]");
    const seen = [];
    while (note.undo()) seen.push(note.text());
    expect(seen.at(-1)).toBe("[[靈感]]");
    expect(seen.join()).not.toContain("想法");
  });

  test("a note left meanwhile comes back with its history, relinked too", () => {
    const note = edited("[[想法]]");
    note.type("新");
    const kept = createKeptHistories();
    kept.keep(AT, note.text(), note.content.history());
    kept.relinked(() => inNote);
    const back = edited("新[[靈感]]", kept.take(AT, "新[[靈感]]"));
    back.undo();
    expect(back.text()).toBe("[[靈感]]");
  });

  test("whatever was done, undoing and redoing after a move goes through the same texts, relinked", () => {
    const links = [
      "[[想法]]",
      "![[舊.png|300]]",
      "[a](圖/舊.png)",
      "[[圖/舊.png#x]]",
      "`[[想法]]`",
    ];
    const step = fc.oneof(
      fc.constantFrom(...links, "x", "\n", "```\n", "- ", "> ", "---\n").map((text) => ({
        _tag: "InsertText" as const,
        text,
      })),
      fc.constantFrom<EditIntent>({ _tag: "DeleteBackward" }, { _tag: "InsertLineBreak" }),
    );
    const steps = fc.array(fc.record({ line: fc.nat(6), column: fc.nat(12), step }), {
      maxLength: 12,
    });
    fc.assert(
      fc.property(steps, fc.nat(6), (all, undone) => {
        const note = edited("甲 [[想法]]\n![[舊.png]]\n乙");
        for (const { line, column, step: intent } of all) {
          note.select(line, column);
          note.do(intent);
        }
        /** Every text there is, from the first to the last one redone. */
        const texts = () => {
          const seen = [];
          while (note.undo());
          do seen.push(note.text());
          while (note.redo());
          return seen;
        };
        const were = texts();
        for (let count = 0; count < undone; count++) note.undo();
        const now = note.text();
        note.content.replace(inNote);
        expect(note.text()).toBe(relinked(now));
        // One that is the same as the one before it by now is no step any more.
        const expected = were.map(relinked).filter((text, at, them) => text !== them[at - 1]);
        expect(texts()).toEqual(expected);
      }),
    );
  });
});

describe("something done outside the note", () => {
  const outside = () => {
    const calls: string[] = [];
    let applies = true;
    const step: OutsideStep = {
      undo: () => applies && calls.push("undo") > 0,
      redo: () => applies && calls.push("redo") > 0,
    };
    return { step, calls, stop: () => (applies = false) };
  };

  test("is undone in its turn, the text as it is, and redone in it too", () => {
    const { step, calls } = outside();
    const note = edited("");
    note.type("前");
    note.content.addOutsideStep(step);
    note.type("後");
    note.undo();
    expect([note.text(), calls]).toEqual(["前", []]);
    expect(note.undo()).toBe(false);
    expect([note.text(), calls]).toEqual(["前", ["undo"]]);
    note.undo();
    expect(note.text()).toBe("");
    note.redo();
    note.redo();
    expect([note.text(), calls]).toEqual(["前", ["undo", "redo"]]);
    note.redo();
    expect(serializeNoteText(note.content.note())).toBe("前後");
  });

  test("with nothing to take back any more, undoing goes on to what was typed before", () => {
    const { step, calls, stop } = outside();
    const note = edited("");
    note.type("前");
    note.content.addOutsideStep(step);
    stop();
    expect(note.undo()).toBe(true);
    expect([note.text(), calls]).toEqual(["", []]);
  });
});
