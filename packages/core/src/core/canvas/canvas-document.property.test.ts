import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { canvasFiles, editOf } from "./canvas-document-testing.ts";
import { joinedUndo } from "./canvas-document.ts";
import {
  type CanvasDocument,
  type CanvasEdit,
  documentText,
  editDocument,
  type Edited,
  openDocument,
  parseCanvas,
  undoEdit,
} from "./index.ts";

const unwrap = <T, E>(result: Result<T, E>): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);

/** A file, and changes of it of one edit or several, each fitting what the ones before left. */
const edited = fc
  .tuple(canvasFiles, fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 5 }))
  .chain(([text, sizes]) =>
    fc.gen().map((generate) => {
      let document = unwrap(openDocument(text));
      let made = 0;
      const changes = sizes.map((size) => {
        const edits: CanvasEdit[] = [];
        let next = document;
        for (let at = 0; at < size; at += 1) {
          made += 1;
          const edit = generate(editOf, next, `new-${made}`);
          edits.push(edit);
          next = unwrap(editDocument(next, [edit])).document;
        }
        const change = unwrap(editDocument(document, edits));
        document = change.document;
        return { edits, change };
      });
      return { text, changes };
    }),
  );

const parsed = (text: string): Readonly<Record<string, unknown>> => {
  const value: unknown = text.trim() === "" ? {} : JSON.parse(text.replace("\uFEFF", ""));
  return isRecord(value) ? value : panic("not an object");
};

/** What a list of the file holds. */
const listIn = (text: string, name: string): readonly unknown[] => {
  const list = parsed(text)[name];
  return Array.isArray(list) ? list : [];
};

/** Each value in the lists of `text`, with where it is written: read apart from the code under test. */
const writtenIn = (text: string) => {
  const found: { readonly from: number; readonly to: number; readonly value: unknown }[] = [];
  let depth = 0;
  let key = "";
  let from: number | undefined;
  const isListed = () => key === "nodes" || key === "edges";
  const token = /"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s\uFEFF{}[\],:"]+/gu;
  for (const { 0: part, index } of text.matchAll(token)) {
    const opens = part === "{" || part === "[";
    const closes = part === "}" || part === "]";
    if (depth === 1 && part.startsWith('"')) key = String(JSON.parse(part));
    if (depth === 2 && isListed() && !closes && part !== ",") from ??= index;
    if (opens) depth += 1;
    if (closes) depth -= 1;
    const to = index + part.length;
    if (depth === 2 && isListed() && from !== undefined) {
      found.push({ from, to, value: JSON.parse(text.slice(from, to)) });
      from = undefined;
    }
  }
  return found;
};

/** `text` with a mark in place of each value of its lists `isLeftAlone` is false of. */
const around = (text: string, isLeftAlone: (value: unknown) => boolean): string => {
  let rest = text;
  for (const { from, to, value } of writtenIn(text).toReversed()) {
    if (!isLeftAlone(value)) rest = `${rest.slice(0, from)}·${rest.slice(to)}`;
  }
  return rest;
};

const idOf = (value: unknown): unknown => (isRecord(value) ? value["id"] : undefined);

const idsComeTwice = (text: string): boolean =>
  ["nodes", "edges"].some((name) => {
    const ids = listIn(text, name).map(idOf);
    return new Set(ids).size < ids.length;
  });

/** The text of a file with what `text` has, written another app's way, and a node added. */
const theirs = {
  id: "theirs",
  type: "text",
  text: "別處加的",
  x: 9999,
  y: 0,
  width: 1,
  height: 1,
};
const writtenElsewhere = (text: string): string => {
  const nodes = [...listIn(text, "nodes"), theirs];
  return JSON.stringify({ ...parsed(text), nodes }, null, 1);
};

/** What the lists of `text` hold, without what was added elsewhere. */
const heldIn = (text: string) => ({
  nodes: listIn(text, "nodes").filter((node) => idOf(node) !== "theirs"),
  edges: listIn(text, "edges"),
});

const settings = { numRuns: 400 };

describe("a canvas edited as text", () => {
  test("opened and written it is the same bytes, and reads as the file does", () => {
    fc.assert(
      fc.property(canvasFiles, (text) => {
        const document = unwrap(openDocument(text));
        expect(documentText(document)).toBe(text);
        expect(document.canvas).toEqual(unwrap(parseCanvas(text)));
      }),
      settings,
    );
  });

  test("after any changes, the file reads as the canvas does", () => {
    fc.assert(
      fc.property(edited, ({ changes }) => {
        for (const { change } of changes) {
          const { document } = change;
          expect(document.canvas).toEqual(unwrap(parseCanvas(documentText(document))));
        }
      }),
      settings,
    );
  });

  test("what no change is about stays as it is written, in its order", () => {
    fc.assert(
      fc.property(edited, ({ text, changes }) => {
        const after = documentText(changes.at(-1)?.change.document ?? panic("no change"));
        const touched = new Set(
          changes.flatMap(({ edits }) =>
            edits.map((edit) =>
              "id" in edit ? edit.id : idOf("node" in edit ? edit.node : edit.edge),
            ),
          ),
        );
        const removed = new Set<unknown>(
          changes.flatMap(({ edits }) =>
            edits.flatMap((edit) => (edit.type === "removeNode" ? [edit.id] : [])),
          ),
        );
        const isAt = (value: unknown, key: string) => isRecord(value) && removed.has(value[key]);
        const isLeftAlone = (value: unknown) =>
          !touched.has(idOf(value)) && !isAt(value, "fromNode") && !isAt(value, "toNode");
        const written = writtenIn(after).map(({ from, to }) => after.slice(from, to));
        const kept = writtenIn(text).flatMap(({ from, to, value }) =>
          isLeftAlone(value) ? [text.slice(from, to)] : [],
        );
        expect(written.filter((raw) => isLeftAlone(JSON.parse(raw)))).toEqual(kept);
        const only = changes.flatMap(({ edits }) => edits);
        const isOnlyChanged = only.every(
          ({ type }) => type === "changeNode" || type === "changeEdge",
        );
        const outside = isOnlyChanged ? after : text;
        expect(around(outside, isLeftAlone)).toBe(around(text, isLeftAlone));
        const { nodes: _, edges: __, ...others } = parsed(text);
        expect(parsed(after)).toMatchObject(others);
        expect(after.startsWith("\uFEFF")).toBe(text.startsWith("\uFEFF"));
        const end = /\s*$/u.exec(text)?.[0] ?? "";
        const isBlank = text.trim() === "";
        expect(isBlank || after.endsWith(`}${end}`)).toBe(true);
      }),
      settings,
    );
  });

  test("undone in turn, the file is what it was after each change, byte for byte, and done again too", () => {
    fc.assert(
      fc.property(edited, ({ text, changes }) => {
        const texts = [text, ...changes.map(({ change }) => documentText(change.document))];
        const redos: Edited["undo"][] = [];
        let document: CanvasDocument = changes.at(-1)?.change.document ?? panic("no change");
        for (const [at, { change }] of [...changes.entries()].toReversed()) {
          const undone = unwrap(undoEdit(document, change.undo));
          document = undone.document;
          redos.push(undone.undo);
          expect(documentText(document)).toBe(texts[at]);
        }
        for (const [at, redo] of redos.toReversed().entries()) {
          document = unwrap(undoEdit(document, redo)).document;
          expect(documentText(document)).toBe(texts[at + 1]);
        }
      }),
      settings,
    );
  });

  test("undone after another app wrote the file its own way, and added to it, only the changes are taken back", () => {
    fc.assert(
      fc.property(edited, ({ text, changes }) => {
        const after = documentText(changes.at(-1)?.change.document ?? panic("no change"));
        let document = unwrap(openDocument(writtenElsewhere(after)));
        let undone = 0;
        for (const { change } of changes.toReversed()) {
          const result = undoEdit(document, change.undo);
          // With an id that comes twice it may be unclear which one is meant: then nothing is changed.
          if (result._tag === "Err" && idsComeTwice(text)) return;
          document = unwrap(result).document;
          undone += 1;
        }
        expect(undone).toBe(changes.length);
        const now = documentText(document);
        expect(heldIn(now)).toEqual(heldIn(text));
        expect(listIn(now, "nodes")).toContainEqual(theirs);
      }),
      settings,
    );
  });

  test("several edits at once come to the same bytes as one after another", () => {
    fc.assert(
      fc.property(edited, ({ text, changes }) => {
        const edits = changes.flatMap((change) => change.edits);
        const once = unwrap(editDocument(unwrap(openDocument(text)), edits));
        const last = changes.at(-1)?.change.document ?? panic("no change");
        expect(documentText(once.document)).toBe(documentText(last));
      }),
      settings,
    );
  });

  test("undone as one, the file is what it was before them all, byte for byte, and done again too", () => {
    fc.assert(
      fc.property(edited, ({ text, changes }) => {
        const undo = changes.map(({ change }) => change.undo).reduce(joinedUndo);
        const last = changes.at(-1)?.change.document ?? panic("no change");
        const undone = unwrap(undoEdit(last, undo));
        expect(documentText(undone.document)).toBe(text);
        const again = unwrap(undoEdit(undone.document, undone.undo));
        expect(documentText(again.document)).toBe(documentText(last));
      }),
      settings,
    );
  });

  test("undone as one after another app wrote the file, only the changes are taken back, and done again too", () => {
    fc.assert(
      fc.property(edited, ({ text, changes }) => {
        const after = documentText(changes.at(-1)?.change.document ?? panic("no change"));
        const undo = changes.map(({ change }) => change.undo).reduce(joinedUndo);
        const undone = undoEdit(unwrap(openDocument(writtenElsewhere(after))), undo);
        // With an id that comes twice it may be unclear which one is meant: then nothing is changed.
        if (undone._tag === "Err" && idsComeTwice(text)) return;
        const back = documentText(unwrap(undone).document);
        expect(heldIn(back)).toEqual(heldIn(text));
        expect(listIn(back, "nodes")).toContainEqual(theirs);
        const reopened = unwrap(openDocument(JSON.stringify(parsed(back))));
        const again = undoEdit(reopened, unwrap(undone).undo);
        if (again._tag === "Err" && idsComeTwice(text)) return;
        const now = documentText(unwrap(again).document);
        expect(heldIn(now)).toEqual(heldIn(after));
        expect(listIn(now, "nodes")).toContainEqual(theirs);
      }),
      settings,
    );
  });
});
