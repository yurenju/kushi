import { describe, expect, test } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { ActivityEvent } from "@kushi/core/sync/protocol.ts";
import { undoableMoves } from "./undoable-moves.ts";

const moved = (from: string, to: string): ActivityEvent => ({
  type: "moveFile",
  from: notePath(from),
  to: notePath(to),
});
const movedFolder = (from: string, to: string): ActivityEvent => ({
  type: "moveFolder",
  from: notePath(from),
  to: notePath(to),
});
const created = (path: string, kind: "file" | "folder" = "file"): ActivityEvent => ({
  type: "create",
  kind,
  path: notePath(path),
});
const deleted = (path: string, kind: "file" | "folder" = "file"): ActivityEvent => ({
  type: "delete",
  kind,
  path: notePath(path),
});

/** Which of `events`, given oldest first and numbered from 1, can be undone. */
const undoable = (events: readonly ActivityEvent[], mainNotes: readonly string[] = []) => {
  const entries = events.map((event, index) => ({ id: String(index + 1), event }));
  return [...undoableMoves(entries.toReversed(), (path) => mainNotes.includes(path))].toSorted();
};

describe("a rename or a move can be undone while what it moved is still where it put it", () => {
  test("a file, or a folder, and nothing else of the log", () => {
    expect(
      undoable([
        created("a.md"),
        moved("a.md", "b.md"),
        movedFolder("草稿", "封存/草稿"),
        { type: "write", path: notePath("b.md"), reason: "edit" },
        deleted("別的.md"),
      ]),
    ).toEqual(["2", "3"]);
  });

  test("renamed twice, only the last; once that is undone, the one before", () => {
    const twice = [moved("a.md", "b.md"), moved("b.md", "c.md")];
    expect(undoable(twice)).toEqual(["2"]);
    // The undo is a rename too: it can be undone, and so can the first.
    expect(undoable([...twice, moved("c.md", "b.md")])).toEqual(["1", "3"]);
  });

  test("not once it is deleted, with its folder too", () => {
    expect(undoable([moved("a.md", "b.md"), deleted("b.md")])).toEqual([]);
    expect(undoable([moved("a.md", "x/a.md"), deleted("x", "folder")])).toEqual([]);
    expect(undoable([movedFolder("x", "y"), deleted("y", "folder")])).toEqual([]);
  });

  test("not when another file has its path by now", () => {
    expect(undoable([moved("a.md", "b.md"), deleted("b.md"), created("b.md")])).toEqual([]);
    expect(undoable([moved("a.md", "b.md"), moved("b.md", "c.md"), moved("x.md", "b.md")])).toEqual(
      ["2", "3"],
    );
    expect(
      undoable([
        moved("a.md", "b.md"),
        moved("b.md", "c.md"),
        { type: "conflictCopy", path: notePath("b.md"), from: notePath("c.md") },
      ]),
    ).toEqual(["2"]);
  });

  test("a file follows the folder it is in, there and back", () => {
    const inFolder = [moved("x/a.md", "x/b.md"), movedFolder("x", "y")];
    expect(undoable(inFolder)).toEqual(["2"]);
    expect(undoable([...inFolder, movedFolder("y", "x")])).toEqual(["1", "3"]);
  });

  test("a folder stays undoable whatever is put in it or taken out of it", () => {
    expect(
      undoable([
        movedFolder("x", "y"),
        created("y/新.md"),
        moved("y/a.md", "a.md"),
        deleted("y/b"),
      ]),
    ).toEqual(["1", "3"]);
  });

  test("not what is in .kushi, nor a note that became a task's main note", () => {
    expect(undoable([moved(".kushi/a.json", ".kushi/b.json")])).toEqual([]);
    const main = [moved("專案/計畫.md", "專案/README.md")];
    expect(undoable(main)).toEqual(["1"]);
    expect(undoable(main, ["專案/README.md"])).toEqual([]);
    // Moved with its folder, it stays one.
    expect(undoable([movedFolder("專案", "封存/專案")], ["封存/專案/README.md"])).toEqual(["1"]);
  });
});
