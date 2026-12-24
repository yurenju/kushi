/**
 * Editing a canvas (白板) as the text of its file: a change writes over only
 * what it is about, and every other byte stays, what Kushi does not know
 * included. What is new is written as the file already writes such things,
 * or as Obsidian does where it has none.
 *
 * A file is held in pieces: each node and edge with its own text, and the
 * text around them. A change makes new pieces only for what it touches, so
 * the nodes it leaves alone stay the same objects in `canvas`, and a large
 * canvas takes it in a few milliseconds.
 */
import { parseJson } from "../../lib/json/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { err, gen, ok, type Result, unreachable } from "../../lib/result/index.ts";
import {
  type BackgroundStyle,
  type Canvas,
  type CanvasColor,
  type CanvasNode,
  canvasOf,
  type Edge,
  edgeOf,
  type EdgeEnd,
  type Group,
  nodeOf,
  NotACanvas,
} from "./canvas-file.ts";
import { holds, type Rect } from "./geometry.ts";
import {
  elementsOf,
  isSameJson,
  memberOf,
  membersOf,
  type ObjectStyle,
  styleOf,
  valueOf,
  withMember,
  writtenObject,
} from "./raw-json.ts";

// What is asked for -----------------------------------------------------------

/** What of a node is to change; what is left out stays as it is. */
export type NodeChange = {
  readonly rect?: Rect;
  /** Null for no colour. */
  readonly color?: CanvasColor | null;
  /** Of a text card. */
  readonly text?: string;
  /** Of a file card: the path from the vault's root. */
  readonly file?: string;
  /** Of a group; empty for none. */
  readonly label?: string;
  /** Of a group; null for none. */
  readonly background?: { readonly file: string; readonly style: BackgroundStyle } | null;
};

/** What of an edge is to change; what is left out stays as it is. */
export type EdgeChange = {
  readonly from?: EdgeEnd;
  readonly to?: EdgeEnd;
  /** Null for no colour. */
  readonly color?: CanvasColor | null;
  /** Empty for none. */
  readonly label?: string;
};

/**
 * One change to a canvas. A node added goes on top, a group under all but
 * the groups it lies in; its id must not be in the file yet. Removing a
 * node removes the edges at it too; removing a group leaves what is in it.
 */
export type CanvasEdit =
  | { readonly type: "addNode"; readonly node: CanvasNode }
  | { readonly type: "changeNode"; readonly id: string; readonly to: NodeChange }
  | { readonly type: "removeNode"; readonly id: string }
  | { readonly type: "addEdge"; readonly edge: Edge }
  | { readonly type: "changeEdge"; readonly id: string; readonly to: EdgeChange }
  | { readonly type: "removeEdge"; readonly id: string };

/**
 * An edit does not fit the canvas as it is, so nothing was changed: what it
 * is about is gone, or its id is taken; it would leave something Kushi
 * cannot read, such as a card too far away; or, undoing, it would write
 * over a change made elsewhere since.
 */
export class EditDoesNotFit {
  readonly _tag = "EditDoesNotFit";
}

// The file in pieces ------------------------------------------------------------

/** A node or an edge as the file has it; neither when Kushi cannot read it. */
type Entry = {
  /** What is written before it: white space, and the comma after the one before. */
  readonly lead: string;
  readonly raw: string;
  readonly value: unknown;
  readonly node: CanvasNode | undefined;
  readonly edge: Edge | undefined;
};

type ListName = "nodes" | "edges";

type List = {
  readonly entries: readonly Entry[];
  /** What is written between the last one and `]`. */
  readonly tail: string;
};

type Lists = Readonly<Record<ListName, List | undefined>>;

/** The text around the lists, and where they go in it. */
type Frame = readonly (string | { readonly list: ListName })[];

type Pieces = { readonly frame: Frame; readonly lists: Lists };

/** A canvas open for editing. Never changed: an edit gives another. */
export type CanvasDocument = {
  readonly canvas: Canvas;
  /** For this module alone. */
  readonly pieces: Pieces;
};

/** Undoing a change (`undoEdit`), wherever the document has got to since. */
export type CanvasUndo = {
  /** The documents after and before the change: undone at once on the first, it is the second again, byte for byte. */
  readonly exact: { readonly after: CanvasDocument; readonly before: CanvasDocument } | undefined;
  /** What to do on any other document, in order. */
  readonly steps: readonly Step[];
  /** What did the change, in order: what undoing the undoing does. */
  readonly done: readonly Step[];
};

/** A document an edit gave, and how to undo the edit: every step back when the edit was several. */
export type Edited = { readonly document: CanvasDocument; readonly undo: CanvasUndo };

const entryOf = (name: ListName, lead: string, raw: string, value: unknown): Entry => ({
  lead,
  raw,
  value,
  node: name === "nodes" ? nodeOf(value) : undefined,
  edge: name === "edges" ? edgeOf(value) : undefined,
});

/** What an entry has at `key`, when that is a string. */
const stringIn = ({ value }: Entry, key: string): string | undefined => {
  const at = isRecord(value) ? value[key] : undefined;
  return typeof at === "string" ? at : undefined;
};

/** The id of an entry that can be read. */
const shownId = ({ node, edge }: Entry): string | undefined => (node ?? edge)?.id;

/** The pieces of `text`, whose JSON is an object with `values` in its lists. */
const piecesOf = (text: string, values: Readonly<Record<string, unknown>>): Pieces => {
  const members = membersOf(text, text.indexOf("{"));
  const frame: (string | { readonly list: ListName })[] = [];
  const lists: Record<ListName, List | undefined> = { nodes: undefined, edges: undefined };
  let past = 0;
  const found = (["nodes", "edges"] as const)
    .flatMap((name) => {
      const value = members.findLast(({ key }) => key === name)?.value;
      return value === undefined ? [] : [{ name, ...value }];
    })
    .toSorted((a, b) => a.from - b.from);
  for (const { name, from, to } of found) {
    const all = values[name];
    let end = from + 1;
    const entries = elementsOf(text, from).map((element, index) => {
      const lead = text.slice(end, element.from);
      end = element.to;
      const value: unknown = Array.isArray(all) ? all[index] : undefined;
      return entryOf(name, lead, text.slice(element.from, element.to), value);
    });
    lists[name] = { entries, tail: text.slice(end, to - 1) };
    frame.push(text.slice(past, from + 1), { list: name });
    past = to - 1;
  }
  frame.push(text.slice(past));
  return { frame, lists };
};

const textOf = ({ frame, lists }: Pieces): string =>
  frame
    .flatMap((piece) => {
      if (typeof piece === "string") return [piece];
      const list = lists[piece.list];
      if (list === undefined) return [];
      return [...list.entries.flatMap(({ lead, raw }) => [lead, raw]), list.tail];
    })
    .join("");

const documentOf = (pieces: Pieces): CanvasDocument => {
  const { nodes, edges } = pieces.lists;
  return {
    canvas: canvasOf(
      nodes?.entries.flatMap(({ node }) => node ?? []) ?? [],
      edges?.entries.flatMap(({ edge }) => edge ?? []) ?? [],
    ),
    pieces,
  };
};

/** Opens `text`, a `.canvas` file's, for editing; its `canvas` is what `parseCanvas` gives. */
export const openDocument = (text: string): Result<CanvasDocument, NotACanvas> => {
  // `trim` takes a BOM too.
  if (text.trim() === "") {
    return ok(documentOf({ frame: [text], lists: { nodes: undefined, edges: undefined } }));
  }
  const parsed = parseJson(text);
  if (parsed._tag === "Err" || !isRecord(parsed.value)) return err(new NotACanvas());
  const { nodes = [], edges = [] } = parsed.value;
  if (!Array.isArray(nodes) || !Array.isArray(edges)) return err(new NotACanvas());
  return ok(documentOf(piecesOf(text, parsed.value)));
};

/** The text of the file, to write. */
export const documentText = ({ pieces }: CanvasDocument): string => textOf(pieces);

// Writing what is new -------------------------------------------------------------

/** An empty canvas as Obsidian writes one. */
const EMPTY_CANVAS = '{\n\t"nodes":[],\n\t"edges":[]\n}';

/** `pieces` with an empty list `name`, where the file had none. */
const withList = (pieces: Pieces, name: ListName): Pieces => {
  const text = textOf(pieces);
  const start = text.indexOf("{");
  if (start === -1) {
    return piecesOf((text.startsWith("\uFEFF") ? "\uFEFF" : "") + EMPTY_CANVAS, {});
  }
  const end = text.lastIndexOf("}") + 1;
  const raw = text.slice(start, end);
  const root = membersOf(raw).length === 0 ? EMPTY_CANVAS : withMember(raw, name, "[]");
  const written = text.slice(0, start) + root + text.slice(end);
  const parsed = parseJson(written);
  return piecesOf(written, parsed._tag === "Ok" && isRecord(parsed.value) ? parsed.value : {});
};

const OTHER = { nodes: "edges", edges: "nodes" } as const;

/** What is written before the first entry of the empty list `name`, and after the last. */
const spacingOf = ({ frame, lists }: Pieces, name: ListName) => {
  const other = lists[OTHER[name]];
  const [first] = other?.entries ?? [];
  if (other !== undefined && first !== undefined) return { lead: first.lead, tail: other.tail };
  const [text] = frame;
  const [, line, indent] =
    /^\uFEFF?\s*\{[ \t]*(\r?\n)([ \t]*)/u.exec(typeof text === "string" ? text : "") ?? [];
  return line === undefined || indent === undefined
    ? { lead: "", tail: "" }
    : { lead: line + indent + indent, tail: line + indent };
};

/** How the file writes a node or an edge, for a new one in the list `name`. */
const entryStyle = ({ lists }: Pieces, name: ListName): ObjectStyle | undefined => {
  const isSample = ({ value }: Entry) => isRecord(value) && Object.keys(value).length > 1;
  const sample =
    lists[name]?.entries.findLast(isSample) ?? lists[OTHER[name]]?.entries.findLast(isSample);
  return sample === undefined ? undefined : styleOf(sample.raw);
};

const jsonOf = (value: string | number): string => JSON.stringify(value);

/** A member of a node or an edge, and its value as JSON; undefined for none. */
type Field = readonly [string, string | undefined];

const rectFields = ({ x, y, width, height }: Rect): readonly Field[] => [
  ["x", jsonOf(x)],
  ["y", jsonOf(y)],
  ["width", jsonOf(width)],
  ["height", jsonOf(height)],
];

const optional = (value: string | null | undefined): string | undefined =>
  value === undefined || value === null || value === "" ? undefined : jsonOf(value);

const backgroundFields = (background: Group["background"] | null): readonly Field[] => [
  ["background", background ? jsonOf(background.file) : undefined],
  // A group covers itself with its image where the file does not say.
  [
    "backgroundStyle",
    background && background.style !== "cover" ? jsonOf(background.style) : undefined,
  ],
];

/** What only a node of its kind has. */
const contentFields = (node: CanvasNode): readonly Field[] => {
  switch (node.kind) {
    case "text":
      return [["text", jsonOf(node.text)]];
    case "file":
      return [
        ["file", jsonOf(node.file)],
        ["subpath", optional(node.subpath)],
      ];
    case "link":
      return [["url", jsonOf(node.url)]];
    case "group":
      return [];
    default:
      return unreachable(node);
  }
};

const nodeFields = (node: CanvasNode): readonly Field[] => [
  ["id", jsonOf(node.id)],
  ["type", jsonOf(node.kind)],
  ...contentFields(node),
  ...rectFields(node.rect),
  ["color", optional(node.color)],
  ...(node.kind === "group"
    ? ([["label", optional(node.label)], ...backgroundFields(node.background ?? null)] as const)
    : []),
];

/** An end of an edge, an arrow only where it is not as the file would be read without: only `to` has one then. */
const endFields = (name: "from" | "to", { node, side, arrow }: EdgeEnd): readonly Field[] => [
  [`${name}Node`, jsonOf(node)],
  [`${name}Side`, optional(side)],
  [`${name}End`, arrow === (name === "to") ? undefined : jsonOf(arrow ? "arrow" : "none")],
];

const edgeFields = ({ id, from, to, color, label }: Edge): readonly Field[] => [
  ["id", jsonOf(id)],
  ...endFields("from", from),
  ...endFields("to", to),
  ["color", optional(color)],
  ["label", optional(label)],
];

/** An entry with `fields`, written in `style`. */
const written = (fields: readonly Field[], style?: ObjectStyle): string =>
  writtenObject(
    fields.flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const])),
    style,
  );

// Steps -----------------------------------------------------------------------------

/**
 * One field an edit sets, as JSON, undefined for none: what it was, and what
 * it is to be. The two are the same for one that stays, but is one value with
 * another that changes.
 */
type FieldStep = {
  readonly key: string;
  readonly was: string | undefined;
  readonly now: string | undefined;
};

/**
 * What an edit comes to: each step says what it expects to find, so that it
 * can be made, or undone, on a canvas changed elsewhere since, and is not
 * where that would undo the other change too.
 */
type Step =
  | {
      readonly type: "put";
      readonly list: ListName;
      readonly raw: string;
      /** Where it goes, counted, and the id of the one before it, undefined for none. */
      readonly index: number;
      readonly after: string | undefined;
      /** The nodes it is an edge between, of those in the file then. */
      readonly ends: readonly string[];
    }
  | {
      readonly type: "take";
      readonly list: ListName;
      readonly raw: string;
      readonly index: number;
    }
  | {
      readonly type: "set";
      readonly list: ListName;
      readonly id: string;
      readonly fields: readonly FieldStep[];
    };

/** The pieces after a step, and the step back. */
type Stepped = { readonly pieces: Pieces; readonly back: Step };

const misfit = (): Result<never, EditDoesNotFit> => err(new EditDoesNotFit());

const entriesOf = ({ lists }: Pieces, name: ListName): readonly Entry[] =>
  lists[name]?.entries ?? [];

const withEntries = (
  pieces: Pieces,
  name: ListName,
  entries: readonly Entry[],
  tail: string,
): Pieces => ({ ...pieces, lists: { ...pieces.lists, [name]: { entries, tail } } });

/** Whether the file has a node with the id `id`, one Kushi cannot read too. */
const hasNode = (pieces: Pieces, id: string): boolean =>
  entriesOf(pieces, "nodes").some((entry) => stringIn(entry, "id") === id);

/** The ids of the nodes an edge says it is between, whether or not they are there. */
const endsOf = (entry: Entry): readonly string[] =>
  ["fromNode", "toNode"].flatMap((key) => stringIn(entry, key) ?? []);

/** Where the entry `id` that shows is. */
const placeOf = (pieces: Pieces, name: ListName, id: string): number =>
  entriesOf(pieces, name).findIndex((entry) => shownId(entry) === id);

const putIn = (
  pieces: Pieces,
  step: Extract<Step, { type: "put" }>,
): Result<Stepped, EditDoesNotFit> => {
  const { list: name, raw, ends } = step;
  const list = pieces.lists[name];
  if (list === undefined) return putIn(withList(pieces, name), step);
  const { entries } = list;
  const made = entryOf(name, "", raw, valueOf(raw));
  const id = shownId(made);
  if (id !== undefined && placeOf(pieces, name, id) !== -1) return misfit();
  if (!ends.every((end) => hasNode(pieces, end))) return misfit();

  const idAt = (at: number) => {
    const entry = entries[at];
    return entry === undefined ? undefined : stringIn(entry, "id");
  };
  const counted = Math.min(step.index, entries.length);
  const before =
    step.after === undefined || idAt(counted - 1) === step.after
      ? -1
      : entries.findIndex((entry) => stringIn(entry, "id") === step.after);
  const index = before === -1 ? counted : before + 1;

  const back: Step = { type: "take", list: name, raw, index };
  const first = entries[0];
  if (first === undefined) {
    const { lead, tail } = spacingOf(pieces, name);
    return ok({ pieces: withEntries(pieces, name, [{ ...made, lead }], tail), back });
  }
  const between = entries[1]?.lead ?? `,${first.lead}`;
  const next =
    index === 0
      ? [{ ...made, lead: first.lead }, { ...first, lead: between }, ...entries.slice(1)]
      : [
          ...entries.slice(0, index),
          { ...made, lead: (entries[index] ?? entries.at(-1))?.lead ?? between },
          ...entries.slice(index),
        ];
  // The only one had no comma before it.
  const placed = next.map((entry, at) =>
    at > 0 && !entry.lead.includes(",") ? { ...entry, lead: between } : entry,
  );
  return ok({ pieces: withEntries(pieces, name, placed, list.tail), back });
};

const takeOut = (
  pieces: Pieces,
  { list: name, raw, index: counted }: Extract<Step, { type: "take" }>,
): Result<Stepped, EditDoesNotFit> => {
  const entries = entriesOf(pieces, name);
  const id = stringIn(entryOf(name, "", raw, valueOf(raw)), "id");
  // Counted from where it was; written anew elsewhere, it is known by its id, and must hold the same.
  const index =
    entries[counted]?.raw === raw ? counted : entries.findIndex((entry) => entry.raw === raw);
  const at = index !== -1 || id === undefined ? index : placeOf(pieces, name, id);
  const entry = entries[at];
  if (entry === undefined || (entry.raw !== raw && !isSameJson(entry.value, valueOf(raw)))) {
    return misfit();
  }
  const before = entries[at - 1];
  const back: Step = {
    type: "put",
    list: name,
    raw: entry.raw,
    index: at,
    after: before === undefined ? undefined : stringIn(before, "id"),
    ends: name === "edges" ? endsOf(entry).filter((end) => hasNode(pieces, end)) : [],
  };
  const left = [...entries.slice(0, at), ...entries.slice(at + 1)];
  const [first] = left;
  if (at === 0 && first !== undefined) left[0] = { ...first, lead: entry.lead };
  const tail = left.length === 0 ? "" : (pieces.lists[name]?.tail ?? "");
  const next = withEntries(pieces, name, left, tail);
  // An edge somebody drew to it since would be left with no end.
  const isLeft =
    name === "nodes" &&
    id !== undefined &&
    !hasNode(next, id) &&
    entriesOf(next, "edges").some((edge) => endsOf(edge).includes(id));
  return isLeft ? misfit() : ok({ pieces: next, back });
};

const isSameValue = (one: string | undefined, other: string | undefined): boolean =>
  one === other ||
  (one !== undefined && other !== undefined && isSameJson(valueOf(one), valueOf(other)));

/**
 * The fields that are one value together: where a node is and how large, and
 * each end of an edge. Changed elsewhere in one of them, putting back another
 * would make a place, or an end, nobody chose.
 */
const WHOLES = [
  ["x", "y", "width", "height"],
  ["fromNode", "fromSide", "fromEnd"],
  ["toNode", "toSide", "toEnd"],
];

/** The fields `key` is one value with, itself among them: alone, for most. */
const wholeOf = (key: string): readonly string[] =>
  WHOLES.find((keys) => keys.includes(key)) ?? [key];

const setFields = (
  pieces: Pieces,
  { list: name, id, fields }: Extract<Step, { type: "set" }>,
): Result<Stepped, EditDoesNotFit> => {
  const at = placeOf(pieces, name, id);
  const entries = entriesOf(pieces, name);
  const entry = entries[at];
  if (entry === undefined) return misfit();
  let { raw } = entry;
  const back: FieldStep[] = [];
  for (const whole of Map.groupBy(fields, ({ key }) => wholeOf(key)[0]).values()) {
    const found = whole.map((field) => ({ ...field, is: memberOf(raw, field.key) }));
    // So elsewhere already.
    if (found.every(({ is, now }) => isSameValue(is, now))) continue;
    if (!found.every(({ is, was }) => isSameValue(is, was))) return misfit();
    for (const { key, now, is } of found) {
      back.push({ key, was: now, now: is });
      if (isSameValue(is, now)) continue;
      if ((key === "fromNode" || key === "toNode") && now !== undefined) {
        const end = valueOf(now);
        if (typeof end !== "string" || !hasNode(pieces, end)) return misfit();
      }
      raw = withMember(raw, key, now);
    }
  }
  const made = entryOf(name, entry.lead, raw, valueOf(raw));
  // It could not be read any more, and would be gone from the canvas.
  if (shownId(made) !== id) return misfit();
  const next = [...entries.slice(0, at), made, ...entries.slice(at + 1)];
  return ok({
    pieces: withEntries(pieces, name, next, pieces.lists[name]?.tail ?? ""),
    back: { type: "set", list: name, id, fields: back },
  });
};

const stepOn = (pieces: Pieces, step: Step): Result<Stepped, EditDoesNotFit> => {
  switch (step.type) {
    case "put":
      return putIn(pieces, step);
    case "take":
      return takeOut(pieces, step);
    case "set":
      return setFields(pieces, step);
    default:
      return unreachable(step);
  }
};

// Edits as steps ----------------------------------------------------------------------

/**
 * Those of `fields` that say something else than `entry` does, with the
 * others each is one value with (`wholeOf`), which stay as they are.
 */
const changing = (entry: Entry, fields: readonly Field[]): readonly FieldStep[] => {
  const changed = fields.flatMap(([key, now]): FieldStep[] => {
    const was = memberOf(entry.raw, key);
    return isSameValue(was, now) ? [] : [{ key, was, now }];
  });
  const keys = new Set(changed.map(({ key }) => key));
  const beside = new Set([...keys].flatMap(wholeOf).filter((key) => !keys.has(key)));
  return [
    ...changed,
    ...[...beside].map((key) => {
      const is = memberOf(entry.raw, key);
      return { key, was: is, now: is };
    }),
  ];
};

/** The step putting an entry with `fields` at `index` of the list `name`. */
const putStep = (
  pieces: Pieces,
  name: ListName,
  fields: readonly Field[],
  index: number,
  ends: readonly string[] = [],
): Step => {
  const before = entriesOf(pieces, name)[index - 1];
  const after = before === undefined ? undefined : stringIn(before, "id");
  const raw = written(fields, entryStyle(pieces, name));
  return { type: "put", list: name, raw, index, after, ends };
};

const addNodeSteps = (
  pieces: Pieces,
  node: CanvasNode,
): Result<readonly Step[], EditDoesNotFit> => {
  const { id, rect } = node;
  const fields = nodeFields(node);
  if (hasNode(pieces, id) || nodeOf(valueOf(written(fields))) === undefined) return misfit();
  const entries = entriesOf(pieces, "nodes");
  const index =
    node.kind === "group"
      ? entries.findLastIndex(
          (each) => each.node?.kind === "group" && holds(each.node.rect, rect),
        ) + 1
      : entries.length;
  return ok([putStep(pieces, "nodes", fields, index)]);
};

const addEdgeSteps = (pieces: Pieces, edge: Edge): Result<readonly Step[], EditDoesNotFit> => {
  const entries = entriesOf(pieces, "edges");
  const taken = entries.some((entry) => stringIn(entry, "id") === edge.id);
  const ends = [edge.from.node, edge.to.node];
  // An edge at a node that does not show would not show either.
  if (taken || ends.some((end) => placeOf(pieces, "nodes", end) === -1)) return misfit();
  return ok([putStep(pieces, "edges", edgeFields(edge), entries.length, ends)]);
};

const changeNodeSteps = (
  pieces: Pieces,
  id: string,
  to: NodeChange,
): Result<readonly Step[], EditDoesNotFit> => {
  const entry = entriesOf(pieces, "nodes")[placeOf(pieces, "nodes", id)];
  const node = entry?.node;
  if (entry === undefined || node === undefined) return misfit();
  const { rect, color, text, file, label, background } = to;
  const isGroup = node.kind === "group";
  if (
    (text !== undefined && node.kind !== "text") ||
    (file !== undefined && node.kind !== "file") ||
    ((label !== undefined || background !== undefined) && !isGroup)
  ) {
    return misfit();
  }
  const fields: Field[] = [];
  if (rect !== undefined) fields.push(...rectFields(rect));
  if (isOtherColor(node.color, color)) fields.push(["color", optional(color)]);
  if (text !== undefined) fields.push(["text", jsonOf(text)]);
  if (file !== undefined) fields.push(["file", jsonOf(file)]);
  if (isGroup && label !== undefined && label !== node.label)
    fields.push(["label", optional(label)]);
  if (isGroup && background !== undefined) {
    const { file: was, style } = node.background ?? {};
    const [asFile, asStyle] = backgroundFields(background);
    if (background?.file !== was && asFile !== undefined) fields.push(asFile);
    if ((background === null || background.style !== style) && asStyle !== undefined) {
      fields.push(asStyle);
    }
  }
  return ok([{ type: "set", list: "nodes", id, fields: changing(entry, fields) }]);
};

/** Whether `color`, when it is to change at all, is another than `was`: one spelled in capitals is not. */
const isOtherColor = (
  was: CanvasColor | undefined,
  color: CanvasColor | null | undefined,
): boolean => color !== undefined && color?.toLowerCase() !== was;

/** The fields to set for an end that `was` to be `end`. */
const endChange = (
  name: "from" | "to",
  was: EdgeEnd,
  end: EdgeEnd | undefined,
): readonly Field[] => {
  if (end === undefined) return [];
  const [node, side, arrow] = endFields(name, end);
  return [
    ...(end.node !== was.node && node !== undefined ? [node] : []),
    ...(end.side !== was.side && side !== undefined ? [side] : []),
    ...(end.arrow !== was.arrow && arrow !== undefined ? [arrow] : []),
  ];
};

const changeEdgeSteps = (
  pieces: Pieces,
  id: string,
  to: EdgeChange,
): Result<readonly Step[], EditDoesNotFit> => {
  const entry = entriesOf(pieces, "edges")[placeOf(pieces, "edges", id)];
  const edge = entry?.edge;
  if (entry === undefined || edge === undefined) return misfit();
  const ends = [to.from?.node, to.to?.node].filter((end) => end !== undefined);
  if (ends.some((end) => placeOf(pieces, "nodes", end) === -1)) return misfit();
  const fields: Field[] = [
    ...endChange("from", edge.from, to.from),
    ...endChange("to", edge.to, to.to),
  ];
  if (isOtherColor(edge.color, to.color)) fields.push(["color", optional(to.color)]);
  if (to.label !== undefined && to.label !== edge.label) fields.push(["label", optional(to.label)]);
  return ok([{ type: "set", list: "edges", id, fields: changing(entry, fields) }]);
};

const removeSteps = (
  pieces: Pieces,
  name: ListName,
  id: string,
): Result<readonly Step[], EditDoesNotFit> => {
  const at = placeOf(pieces, name, id);
  const entry = entriesOf(pieces, name)[at];
  if (entry === undefined) return misfit();
  const take: Step = { type: "take", list: name, raw: entry.raw, index: at };
  // Another node with the same id takes over the edges.
  const shared =
    entriesOf(pieces, "nodes").filter((each) => stringIn(each, "id") === id).length > 1;
  if (name === "edges" || shared) return ok([take]);
  // Those that do not show, as their other end is not there, go too. From the last, as each moves those after it.
  const edges = entriesOf(pieces, "edges")
    .flatMap((edge, index): Step[] =>
      endsOf(edge).includes(id) ? [{ type: "take", list: "edges", raw: edge.raw, index }] : [],
    )
    .toReversed();
  return ok([...edges, take]);
};

const stepsOf = (pieces: Pieces, edit: CanvasEdit): Result<readonly Step[], EditDoesNotFit> => {
  switch (edit.type) {
    case "addNode":
      return addNodeSteps(pieces, edit.node);
    case "changeNode":
      return changeNodeSteps(pieces, edit.id, edit.to);
    case "removeNode":
      return removeSteps(pieces, "nodes", edit.id);
    case "addEdge":
      return addEdgeSteps(pieces, edit.edge);
    case "changeEdge":
      return changeEdgeSteps(pieces, edit.id, edit.to);
    case "removeEdge":
      return removeSteps(pieces, "edges", edit.id);
    default:
      return unreachable(edit);
  }
};

/**
 * Makes `edits` on `document`, in order, as one change: all of them, or
 * none when one does not fit. An edit that says what is so already changes
 * no byte.
 */
export const editDocument = (
  document: CanvasDocument,
  edits: readonly CanvasEdit[],
): Result<Edited, EditDoesNotFit> =>
  gen(function* () {
    let { pieces } = document;
    const done: Step[] = [];
    const back: Step[] = [];
    for (const edit of edits) {
      for (const step of yield* stepsOf(pieces, edit)) {
        if (step.type === "set" && step.fields.length === 0) continue;
        const stepped = yield* stepOn(pieces, step);
        pieces = stepped.pieces;
        done.push(step);
        back.unshift(stepped.back);
      }
    }
    const after = done.length === 0 ? document : documentOf(pieces);
    return {
      document: after,
      undo: { exact: { after, before: document }, steps: back, done },
    };
  });

/**
 * Undoes a change on `document`, whatever came after it. Right after it, the
 * file is what it was, byte for byte. Once something else changed the file,
 * only what the change did is taken back, and nothing at all
 * (EditDoesNotFit) where another change has been made to the same thing
 * since: a field, or a node's place and size together, or an end of an edge. Its own `undo` does the change again (重做).
 */
export const undoEdit = (
  document: CanvasDocument,
  { exact, steps, done }: CanvasUndo,
): Result<Edited, EditDoesNotFit> => {
  if (exact?.after === document) {
    const { after, before } = exact;
    const redo: CanvasUndo = { exact: { after: before, before: after }, steps: done, done: steps };
    return ok({ document: before, undo: redo });
  }
  return gen(function* () {
    let { pieces } = document;
    const back: Step[] = [];
    for (const step of steps) {
      const stepped = yield* stepOn(pieces, step);
      pieces = stepped.pieces;
      back.unshift(stepped.back);
    }
    const after = documentOf(pieces);
    return {
      document: after,
      undo: { exact: { after, before: document }, steps: back, done: steps },
    };
  });
};

/** Undoes two changes made one after the other, `first` and then `next`, as one. */
export const joinedUndo = (first: CanvasUndo, next: CanvasUndo): CanvasUndo => ({
  exact:
    first.exact !== undefined && first.exact.after === next.exact?.before
      ? { after: next.exact.after, before: first.exact.before }
      : undefined,
  steps: [...next.steps, ...first.steps],
  done: [...first.done, ...next.done],
});

// Files that move ------------------------------------------------------------------------

/** Where the file a canvas names as `file` is once a move is made; undefined when the move leaves it. */
export type MovedTo = (file: string) => string | undefined;

/** The field a node names a file of the vault by, and what it holds. */
const fileNamedIn = (value: unknown) => {
  if (!isRecord(value)) return undefined;
  const key = value["type"] === "file" ? "file" : "background";
  const file = value["type"] === "file" || value["type"] === "group" ? value[key] : undefined;
  return typeof file === "string" ? { key, file } : undefined;
};

/** Whether the file a node names moves. */
const namesMoved = (value: unknown, movedTo: MovedTo): boolean => {
  const file = fileNamedIn(value)?.file;
  return file !== undefined && (movedTo(file) ?? file) !== file;
};

/** The node `raw` with the file it names where it moved. */
const nodeMoved = (raw: string, movedTo: MovedTo): string => {
  const named = fileNamedIn(valueOf(raw));
  const moved = named === undefined ? undefined : movedTo(named.file);
  return named === undefined || moved === undefined
    ? raw
    : withMember(raw, named.key, jsonOf(moved));
};

/**
 * `document` with the files its nodes name where they moved: `document`
 * itself when none did. Not an edit, so there is nothing to undo; what was
 * done before it is to be undone with `undoAfterMove`.
 */
export const documentAfterMove = (document: CanvasDocument, movedTo: MovedTo): CanvasDocument => {
  const { nodes } = document.pieces.lists;
  if (nodes === undefined) return document;
  if (!nodes.entries.some(({ value }) => namesMoved(value, movedTo))) return document;
  const entries = nodes.entries.map((entry) => {
    if (!namesMoved(entry.value, movedTo)) return entry;
    const raw = nodeMoved(entry.raw, movedTo);
    return entryOf("nodes", entry.lead, raw, valueOf(raw));
  });
  return documentOf(withEntries(document.pieces, "nodes", entries, nodes.tail));
};

/** `undo` for the document `documentAfterMove` gave: it brings back no path from before the move. */
export const undoAfterMove = (undo: CanvasUndo, movedTo: MovedTo): CanvasUndo => {
  const valueAfter = (raw: string | undefined): string | undefined => {
    const file = raw === undefined ? undefined : valueOf(raw);
    const moved = typeof file === "string" ? movedTo(file) : undefined;
    return moved === undefined ? raw : jsonOf(moved);
  };
  const stepAfter = (step: Step): Step => {
    if (step.list === "edges") return step;
    if (step.type !== "set") return { ...step, raw: nodeMoved(step.raw, movedTo) };
    return {
      ...step,
      fields: step.fields.map((field) =>
        field.key === "file" || field.key === "background"
          ? { ...field, was: valueAfter(field.was), now: valueAfter(field.now) }
          : field,
      ),
    };
  };
  return { exact: undefined, steps: undo.steps.map(stepAfter), done: undo.done.map(stepAfter) };
};

/**
 * `text`, a `.canvas` file's, with the files its nodes name where they
 * moved, every other byte as it was: `text` itself when none did, or when it
 * is no canvas.
 */
export const canvasTextAfterMove = (text: string, movedTo: MovedTo): string => {
  const parsed = parseJson(text);
  if (parsed._tag === "Err" || !isRecord(parsed.value)) return text;
  const { nodes } = parsed.value;
  // Most name nothing that moved: then the text need not be taken apart.
  if (!Array.isArray(nodes) || !nodes.some((node) => namesMoved(node, movedTo))) return text;
  const opened = openDocument(text);
  return opened._tag === "Ok" ? documentText(documentAfterMove(opened.value, movedTo)) : text;
};
