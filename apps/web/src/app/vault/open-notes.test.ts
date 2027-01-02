import { describe, expect, test } from "vitest";
import { childPath, type NotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createOpenNotes, type NoteInPane, type OpenNote } from "./open-notes.ts";

const path = (raw: string): NotePath => childPath(undefined, raw);

/** An editor that counts how often it was focused. */
const editorCounting = (inUse = () => true) => {
  let focused = 0;
  const inPane: NoteInPane = {
    outline: () => ({ headings: [], current: undefined }),
    showHeading: () => undefined,
    pane: 1,
    inUse,
    chooseTask: () => undefined,
    folding: () => undefined,
    counted: () => ({ words: 0, characters: 0, selected: false }),
    focus: () => undefined,
    focusAtStart: () => {
      focused += 1;
    },
  };
  const note: OpenNote = {
    text: () => "",
    rewriteLinks: () => undefined,
    addOutsideStep: () => undefined,
    note: () => panic("not asked for in this test"),
    removeImage: () => panic("not changed in this test"),
    putImageBack: () => panic("not changed in this test"),
    hold: async () => () => undefined,
    movedTo: () => undefined,
    pending: () => false,
    deleted: () => undefined,
    isMade: () => true,
    isGone: () => false,
    title: () => undefined,
    editTitle: () => panic("not edited in this test"),
    toBeMadeFor: () => undefined,
    composed: () => Promise.resolve(),
    wasRead: () => undefined,
    keepOpen: () => () => undefined,
    showIn: () => panic("not shown in this test"),
    inPane: () => (inUse() ? inPane : undefined),
    nextBeginsAs: () => () => undefined,
  };
  return { note, focused: () => focused };
};

describe("focusing a note once it opens", () => {
  test("focuses the editor on that note when it is added, not one on another note", () => {
    const notes = createOpenNotes();
    const other = editorCounting();
    const created = editorCounting();
    notes.focusOnceOpen(path("新.md"));
    notes.add(path("舊.md"), other.note);
    expect(other.focused()).toBe(0);
    notes.add(path("新.md"), created.note);
    expect(created.focused()).toBe(1);
  });

  test("focuses it again when it is added again, as React's strict mode does", () => {
    const notes = createOpenNotes();
    const first = editorCounting();
    const second = editorCounting();
    notes.focusOnceOpen(path("新.md"));
    notes.add(path("新.md"), first.note)();
    notes.add(path("新.md"), second.note);
    expect(second.focused()).toBe(1);
  });

  test("forgets it once an editor on another note is added after it", () => {
    const notes = createOpenNotes();
    const later = editorCounting();
    notes.focusOnceOpen(path("新.md"));
    notes.add(path("新.md"), editorCounting().note);
    notes.add(path("別的.md"), editorCounting().note);
    notes.add(path("新.md"), later.note);
    expect(later.focused()).toBe(0);
  });
});

test("a note about to open is not focused in a pane that is not in use, nor forgotten as one there opens", () => {
  const notes = createOpenNotes();
  const beside = editorCounting(() => false);
  const created = editorCounting();
  notes.focusOnceOpen(path("新.md"));
  notes.add(path("新.md"), beside.note);
  expect(beside.focused()).toBe(0);
  notes.add(path("新.md"), created.note);
  notes.add(path("別的.md"), beside.note);
  notes.shown(path("新.md"));
  expect(created.focused()).toBe(2);
});

describe("editing a note's name", () => {
  /** A note name that counts how often it was put in editing. */
  const counted = (inUse = () => true) => {
    let edited = 0;
    return {
      name: { of: "name", inUse, edit: () => (edited += 1) } as const,
      edited: () => edited,
    };
  };

  test("asked for before the note opens, is done once it opens, for that note only, once", () => {
    const notes = createOpenNotes();
    notes.editName(path("未命名.md"));
    const old = counted();
    notes.addNameEditor(path("舊.md"), old.name);
    expect(old.edited()).toBe(0);
    const untitled = counted();
    const remove = notes.addNameEditor(path("未命名.md"), untitled.name);
    expect(untitled.edited()).toBe(1);
    remove();
    notes.addNameEditor(path("未命名.md"), untitled.name);
    expect(untitled.edited()).toBe(1);
  });

  test("asked for while the note is open, is done at once", () => {
    const notes = createOpenNotes();
    const name = counted();
    notes.addNameEditor(path("想法.md"), name.name);
    notes.editName(path("想法.md"));
    expect(name.edited()).toBe(1);
  });

  test("is not done for a note name removed", () => {
    const notes = createOpenNotes();
    const name = counted();
    notes.addNameEditor(path("想法.md"), name.name)();
    notes.editName(path("想法.md"));
    expect(name.edited()).toBe(0);
  });

  test("with the note in two panes, the name is edited in the one in use", () => {
    const notes = createOpenNotes();
    const left = counted(() => false);
    const right = counted();
    const waits = counted(() => false);
    notes.addNameEditor(path("想法.md"), left.name);
    notes.addNameEditor(path("想法.md"), right.name);
    notes.editName(path("想法.md"));
    expect([left.edited(), right.edited()]).toEqual([0, 1]);
    notes.editName(path("別的.md"));
    notes.addNameEditor(path("別的.md"), waits.name);
    expect(waits.edited()).toBe(0);
  });
});
