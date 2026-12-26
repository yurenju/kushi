import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  type CanvasEdit,
  type CanvasNode,
  type CanvasMove,
  documentAfterMove,
  documentText,
  type EdgeChange,
  editDocument,
  EditDoesNotFit,
  openDocument,
  undoAfterMove,
  undoEdit,
} from "./index.ts";

const unwrap = <T, E>(result: Result<T, E>): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);

const opened = (text: string) => unwrap(openDocument(text));

/** What the file `text` is once `edits` are made. */
const after = (text: string, ...edits: CanvasEdit[]): string =>
  documentText(unwrap(editDocument(opened(text), edits)).document);

const card = (id: string, words: string, x = 0): CanvasNode => ({
  kind: "text",
  id,
  text: words,
  rect: { x, y: 0, width: 250, height: 60 },
  color: undefined,
});

/** As Obsidian writes a canvas. */
const OBSIDIAN = `{
	"nodes":[
		{"id":"g","type":"group","x":-20,"y":-20,"width":900,"height":500,"label":"京都"},
		{"id":"a","type":"file","file":"想法.md","x":0,"y":0,"width":400,"height":400},
		{"id":"b","type":"text","text":"訂旅館","x":500,"y":0,"width":250,"height":60,"color":"4"}
	],
	"edges":[
		{"id":"e","fromNode":"a","fromSide":"right","toNode":"b","toSide":"left"}
	]
}`;

describe("a card added", () => {
  test("goes on a line of its own after the others, as Obsidian writes it", () => {
    expect(after(OBSIDIAN, { type: "addNode", node: card("n", "第一行\n「二」", 10) })).toBe(
      OBSIDIAN.replace(
        '"color":"4"}\n',
        '"color":"4"},\n\t\t{"id":"n","type":"text","text":"第一行\\n「二」","x":10,"y":0,"width":250,"height":60}\n',
      ),
    );
  });

  test.each([
    ["an empty file", ""],
    ["the file a new canvas has", "{}"],
  ])("to %s makes the file Obsidian would", (_, text) => {
    expect(after(text, { type: "addNode", node: card("n", "") })).toBe(
      '{\n\t"nodes":[\n\t\t{"id":"n","type":"text","text":"","x":0,"y":0,"width":250,"height":60}\n\t],\n\t"edges":[]\n}',
    );
  });

  test("is written the way the file writes the others", () => {
    const text = JSON.stringify({ nodes: [{ id: "a", type: "link", url: "u" }] }, null, 2);
    expect(after(text, { type: "addNode", node: card("n", "二") })).toBe(
      JSON.stringify(
        {
          nodes: [
            { id: "a", type: "link", url: "u" },
            { id: "n", type: "text", text: "二", x: 0, y: 0, width: 250, height: 60 },
          ],
        },
        null,
        2,
      ),
    );
  });

  test("a group goes under the cards, on the group it lies in", () => {
    const group = (id: string, x: number): CanvasEdit => ({
      type: "addNode",
      node: {
        kind: "group",
        id,
        label: "",
        background: undefined,
        color: undefined,
        rect: { x, y: 0, width: 50, height: 50 },
      },
    });
    const document = opened(after(OBSIDIAN, group("inside", 0), group("outside", 5000)));
    expect(document.canvas.nodes.map(({ id }) => id)).toEqual(["outside", "g", "inside", "a", "b"]);
  });
});

describe("a card changed", () => {
  test("only what changes is written over", () => {
    const text =
      '{"nodes":[{ "id":"a", "x":1e1, "y":2.0, "type":"text", "text":"\\u4e00", "width":30,"height":40, "color":"#ABCDEF", "next":[1, 2] }]}\r\n';
    expect(
      after(text, {
        type: "changeNode",
        id: "a",
        to: { rect: { x: 10, y: 7, width: 30, height: 40 }, color: "#abcdef" },
      }),
    ).toBe(text.replace("2.0", "7"));
    expect(after(text, { type: "changeNode", id: "a", to: { color: null } })).toBe(
      text.replace(', "color":"#ABCDEF"', ""),
    );
    expect(after(text, { type: "changeNode", id: "a", to: { text: "二" } })).toBe(
      text.replace("\\u4e00", "二"),
    );
  });

  test("a field that comes twice is changed where it is read, and is gone once removed", () => {
    const text =
      '{"nodes":[{"id":"a","type":"text","text":"","x":0,"y":0,"width":1,"height":1,"color":"1","color":"2"}]}';
    expect(after(text, { type: "changeNode", id: "a", to: { color: "3" } })).toBe(
      text.replace('"2"', '"3"'),
    );
    expect(after(text, { type: "changeNode", id: "a", to: { color: null } })).toBe(
      text.replace(',"color":"1","color":"2"', ""),
    );
  });
});

describe("a card removed", () => {
  test("goes with the edges at it, one to a node that is not there too, and no other", () => {
    const text = OBSIDIAN.replace(
      '"toSide":"left"}\n',
      '"toSide":"left"},\n\t\t{"id":"lost","fromNode":"b","toNode":"不在"},\n\t\t{"id":"other","fromNode":"不在","toNode":"a"}\n',
    );
    const left = after(text, { type: "removeNode", id: "b" });
    expect(left).toBe(`{
	"nodes":[
		{"id":"g","type":"group","x":-20,"y":-20,"width":900,"height":500,"label":"京都"},
		{"id":"a","type":"file","file":"想法.md","x":0,"y":0,"width":400,"height":400}
	],
	"edges":[
		{"id":"other","fromNode":"不在","toNode":"a"}
	]
}`);
  });

  test("the last one leaves an empty canvas", () => {
    const text =
      '{\n\t"nodes":[\n\t\t{"id":"a","type":"link","url":"u","x":0,"y":0,"width":1,"height":1}\n\t],\n\t"edges":[]\n}';
    expect(after(text, { type: "removeNode", id: "a" })).toBe('{\n\t"nodes":[],\n\t"edges":[]\n}');
  });
});

describe("an edge", () => {
  test("added is written as Obsidian does, its arrows only where they are not the usual", () => {
    const edge = {
      id: "n",
      from: { node: "b", side: "top", arrow: true },
      to: { node: "g", side: undefined, arrow: false },
      color: "1",
      label: "然後",
    } as const;
    expect(after(OBSIDIAN, { type: "addEdge", edge })).toBe(
      OBSIDIAN.replace(
        '"toSide":"left"}\n',
        '"toSide":"left"},\n\t\t{"id":"n","fromNode":"b","fromSide":"top","fromEnd":"arrow","toNode":"g","toEnd":"none","color":"1","label":"然後"}\n',
      ),
    );
  });

  test("moved to another card, its arrow turned off", () => {
    const to = { node: "g", side: "top", arrow: false } as const;
    expect(after(OBSIDIAN, { type: "changeEdge", id: "e", to: { to } })).toBe(
      OBSIDIAN.replace(
        '"toNode":"b","toSide":"left"}',
        '"toNode":"g","toSide":"top","toEnd":"none"}',
      ),
    );
  });
});

describe("an edit that does not fit changes nothing", () => {
  test.each<[string, CanvasEdit]>([
    ["a card that is not there", { type: "removeNode", id: "x" }],
    ["an id that is taken", { type: "addNode", node: card("a", "") }],
    [
      "an edge to a card that is not there",
      { type: "changeEdge", id: "e", to: { to: { node: "x", side: undefined, arrow: true } } },
    ],
    [
      "a card where Kushi could not read it any more",
      { type: "changeNode", id: "b", to: { rect: { x: 2e6, y: 0, width: 1, height: 1 } } },
    ],
    ["text for a note's card", { type: "changeNode", id: "a", to: { text: "" } }],
  ])("%s, nor any edit with it", (_, edit) => {
    const edits: CanvasEdit[] = [{ type: "changeNode", id: "b", to: { color: null } }, edit];
    expect(editDocument(opened(OBSIDIAN), edits)).toEqual(
      expect.objectContaining({ _tag: "Err", error: new EditDoesNotFit() }),
    );
  });
});

describe("undoing once the file changed elsewhere", () => {
  const moved = unwrap(
    editDocument(opened(OBSIDIAN), [
      { type: "changeNode", id: "b", to: { rect: { x: 600, y: 0, width: 250, height: 60 } } },
    ]),
  );

  test("takes back the change, and leaves what was changed there, on the same card too", () => {
    const there = documentText(moved.document).replace("訂旅館", "訂好了").replace("京都", "大阪");
    expect(documentText(unwrap(undoEdit(opened(there), moved.undo)).document)).toBe(
      OBSIDIAN.replace("訂旅館", "訂好了").replace("京都", "大阪"),
    );
  });

  test.each([
    ["moved on another way", '"y":0', '"y":500'],
    ["made larger", '"height":60', '"height":90'],
  ])("does not put a card %s since where nobody had it", (_, was, now) => {
    const text = documentText(moved.document);
    const at = text.indexOf('"id":"b"');
    const there = opened(text.slice(0, at) + text.slice(at).replace(was, now));
    expect(documentText(there)).not.toBe(text);
    expect(undoEdit(there, moved.undo)._tag).toBe("Err");
  });

  test("a card put back there already stays there, and its colour from there too", () => {
    const there = OBSIDIAN.replace("京都", "大阪");
    expect(documentText(unwrap(undoEdit(opened(there), moved.undo)).document)).toBe(there);
  });

  test("an end of an edge is taken back whole or not at all, the other end left as it is", () => {
    const more = after(OBSIDIAN, { type: "addNode", node: card("n", "一") });
    const { document, undo } = unwrap(
      editDocument(opened(more), [
        { type: "changeEdge", id: "e", to: { to: { node: "n", side: "left", arrow: true } } },
      ]),
    );
    const elsewhere = (to: EdgeChange) =>
      unwrap(editDocument(document, [{ type: "changeEdge", id: "e", to }])).document;
    const side = elsewhere({ to: { node: "n", side: "top", arrow: true } });
    expect(undoEdit(side, undo)._tag).toBe("Err");
    const arrow = elsewhere({ to: { node: "n", side: "left", arrow: false } });
    expect(undoEdit(arrow, undo)._tag).toBe("Err");

    const other = elsewhere({ from: { node: "a", side: "top", arrow: true }, label: "先" });
    const [was] = opened(OBSIDIAN).canvas.edges;
    expect(unwrap(undoEdit(other, undo)).document.canvas.edges).toEqual([
      { ...was, from: { node: "a", side: "top", arrow: true }, label: "先" },
    ]);
  });

  test("does nothing where the same thing was changed", () => {
    const there = opened(documentText(moved.document).replace('"x":600', '"x":700'));
    expect(undoEdit(there, moved.undo)._tag).toBe("Err");
  });

  test("does not take back a card somebody has written in, or drawn an edge to, since", () => {
    const { document, undo } = unwrap(
      editDocument(opened(OBSIDIAN), [{ type: "addNode", node: card("n", "一") }]),
    );
    const text = documentText(document);
    expect(undoEdit(opened(text.replace('"一"', '"改過"')), undo)._tag).toBe("Err");
    expect(undoEdit(opened(text.replace('"toNode":"b"', '"toNode":"n"')), undo)._tag).toBe("Err");
    expect(documentText(unwrap(undoEdit(opened(`${text}\n`), undo)).document)).toBe(
      `${OBSIDIAN}\n`,
    );
  });

  test("does not bring back an edge to a card that is gone", () => {
    const { document, undo } = unwrap(
      editDocument(opened(OBSIDIAN), [{ type: "removeEdge", id: "e" }]),
    );
    const without = unwrap(editDocument(document, [{ type: "removeNode", id: "b" }])).document;
    expect(undoEdit(without, undo)._tag).toBe("Err");
  });

  test("a card brought back is where it was among the others, with its edges", () => {
    const { document, undo } = unwrap(
      editDocument(opened(OBSIDIAN), [{ type: "removeNode", id: "a" }]),
    );
    const there = opened(documentText(document).replace("訂旅館", "訂好了"));
    expect(documentText(unwrap(undoEdit(there, undo)).document)).toBe(
      // The edge was the only one, so its list had gone to one line meanwhile.
      OBSIDIAN.replace("訂旅館", "訂好了"),
    );
  });
});

describe("a file moved while a canvas is open", () => {
  const move: CanvasMove = {
    fileTo: (file) => (file === "想法.md" ? "舊/靈感.md" : undefined),
    linksIn: (text) =>
      Array.from(text.matchAll(/(?<=\[\[)想法(?=\]\])/g), ({ index }) => ({
        from: index,
        to: index + 2,
        text: "靈感",
      })),
  };

  test("the canvas names it where it is, and undoing brings back no path from before", () => {
    const { document, undo } = unwrap(
      editDocument(opened(OBSIDIAN), [{ type: "removeNode", id: "a" }]),
    );
    const removed = documentAfterMove(document, move);
    expect(removed).toBe(document);
    const back = unwrap(undoEdit(removed, undoAfterMove(undo, move))).document;
    expect(documentText(back)).toBe(OBSIDIAN.replace("想法.md", "舊/靈感.md"));
    expect(documentText(documentAfterMove(opened(OBSIDIAN), move))).toBe(documentText(back));
  });

  test("a text card links to it where it is, and so does what is undone and done again", () => {
    const linked = opened(OBSIDIAN.replace("訂旅館", "訂旅館 [[想法]]"));
    const id = linked.canvas.nodes.find(({ kind }) => kind === "text")?.id ?? panic("no text card");
    const edit = { type: "changeNode", id, to: { text: "[[想法]] 訂好了" } } as const;
    const { document, undo } = unwrap(editDocument(linked, [edit]));
    const moved = documentAfterMove(document, move);
    expect(documentText(moved)).toContain('"[[靈感]] 訂好了"');
    const back = unwrap(undoEdit(moved, undoAfterMove(undo, move)));
    expect(documentText(back.document)).toContain('"訂旅館 [[靈感]]"');
    expect(documentText(unwrap(undoEdit(back.document, back.undo)).document)).toBe(
      documentText(moved),
    );
  });
});
