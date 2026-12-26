import { describe, expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import { applyEditIntent, createState, type EditorState } from "./edit-intents.ts";
import { emptyHistory, type History, recordEdit } from "./history.ts";
import { createKeptHistories, KEPT_HISTORIES } from "./kept-histories.ts";
import { serializeNoteText } from "./note-text.ts";

const A = notePath("甲.md");
const B = notePath("乙.md");

/** A note that began as `text`, with each of `typed` typed at its start, an undo step each. */
const edited = (text: string, typed: readonly string[]) => {
  let state: EditorState = createState(text);
  let history: History = emptyHistory;
  for (const [index, more] of typed.entries()) {
    const edit = applyEditIntent(state, { _tag: "InsertText", text: more });
    history = recordEdit(history, state, edit, "alone", index);
    ({ state } = edit);
  }
  return { text: serializeNoteText(state.note), history };
};

const stepsOf = ({ undo, redo }: History) => [undo.length, redo.length];

test("back at a note with the text it was left with, its history is there, once", () => {
  const kept = createKeptHistories();
  const { text, history } = edited("", ["一", "二"]);
  kept.keep(A, text, { ...history, newestStepGrows: true });
  expect(kept.take(A, text)).toEqual({ ...history, newestStepGrows: false });
  expect(kept.take(A, text)).toEqual(emptyHistory);
});

test("with another text there is nothing to undo, not even back at the first", () => {
  const kept = createKeptHistories();
  const { text, history } = edited("", ["一"]);
  kept.keep(A, text, history);
  expect(kept.take(A, `${text}別處`)).toEqual(emptyHistory);
  expect(kept.take(A, text)).toEqual(emptyHistory);
});

test("a note moved keeps its history, and one deleted does not", () => {
  const kept = createKeptHistories();
  const { text, history } = edited("", ["一"]);
  kept.keep(A, text, history);
  kept.moved(new Map([[A, B]]));
  expect(stepsOf(kept.take(A, text))).toEqual([0, 0]);
  expect(stepsOf(kept.take(B, text))).toEqual([1, 0]);
  kept.keep(A, text, history);
  kept.forget(A);
  expect(stepsOf(kept.take(A, text))).toEqual([0, 0]);
});

test("a note moved to where another was has its own", () => {
  const kept = createKeptHistories();
  const one = edited("", ["一"]);
  const two = edited("", ["一", "二"]);
  kept.keep(A, one.text, one.history);
  kept.keep(B, two.text, two.history);
  kept.moved(new Map([[A, B]]));
  expect(stepsOf(kept.take(B, one.text))).toEqual([1, 0]);
});

describe("what is kept has an end", () => {
  test("in how many notes: the ones left longest ago go", () => {
    const kept = createKeptHistories();
    const { text, history } = edited("", ["一"]);
    const paths = Array.from({ length: KEPT_HISTORIES + 2 }, (_, at) => notePath(`${at}.md`));
    for (const path of paths) kept.keep(path, text, history);
    const left = paths.map((path) => stepsOf(kept.take(path, text))[0]);
    expect(left).toEqual([0, 0, ...paths.slice(2).map(() => 1)]);
  });

  test("in how much: of a long history the last steps stay, and other notes go for them", () => {
    // The steps hold 3, 5, 7, 9 and 11: a line before, one after, and what the two say.
    const kept = createKeptHistories(33);
    const { text, history } = edited("", ["一", "二", "三", "四", "五"]);
    kept.keep(A, text, history);
    expect(stepsOf(kept.take(A, text))).toEqual([4, 0]);
    const { text: other, history: small } = edited("", ["一"]);
    kept.keep(B, other, small);
    kept.keep(A, text, history);
    expect(stepsOf(kept.take(B, other))).toEqual([0, 0]);
    expect(stepsOf(kept.take(A, text))).toEqual([4, 0]);
  });
});
