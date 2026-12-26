/**
 * Editing a canvas (白板) as the text of its file: a change writes over only
 * what it is about, and every other byte stays, what Kushi does not know
 * included. What is new is written as the file already writes such things,
 * or as Obsidian does where it has none.
 *
 * A file is held in pieces: each node and edge with its own text, and the
 * text around them. A change makes new pieces only for what it touches, so
 * the nodes it leaves alone stay the same objects in `canvas`. The edits of
 * one change are made on one copy, a draft, that finds things by their ids:
 * all of a large canvas is moved in a few milliseconds.
 */
import { parseJson } from "../../lib/json/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { err, gen, ok, panic, type Result, unreachable } from "../../lib/result/index.ts";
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
  type Member,
  membersOf,
  type ObjectStyle,
  styleOf,
  type TextEdit,
  valueOf,
  withMember,
  withStringEdited,
  writtenObject,
} from "./raw-json.ts";

// What is asked for -----------------------------------------------------------

/** What of a node is to change; what is left out stays as it is. */
type NodeChange = {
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

const misfit = (): Result<never, EditDoesNotFit> => err(new EditDoesNotFit());

/**
 * A list while a change is made to it: its entries, changed in place, and
 * what is looked up in them. One change may be about over a thousand of
 * them, so none of its steps goes through them all by id.
 */
type DraftList = {
  /** The list as it was. */
  readonly was: List;
  isChanged: boolean;
  readonly entries: Entry[];
  tail: string;
  /** The entries by their ids, those that do not show too. */
  readonly byId: Map<string, Entry[]>;
  /** The edges by the ids of the nodes they say they are between. */
  readonly byEnd: Map<string, Entry[]>;
};

/** The pieces of a document while a change is made to them; dropped when the change does not fit. */
type Draft = {
  frame: Frame;
  lists: Record<ListName, DraftList | undefined>;
  /** The entry read last (`membersIn`). */
  read: { readonly entry: Entry; readonly members: readonly Member[] } | undefined;
};

/** The ids of the nodes an edge says it is between, whether or not they are there: one where both ends are at it. */
const endsOf = (entry: Entry): readonly string[] => {
  const from = stringIn(entry, "fromNode");
  const to = stringIn(entry, "toNode");
  return [from, to === from ? undefined : to].filter((end) => end !== undefined);
};

/** Each index an entry is in, and the key it is there by. */
const indexesOf = ({ byId, byEnd }: DraftList, entry: Entry) => {
  const id = stringIn(entry, "id");
  return [
    ...(id === undefined ? [] : [{ index: byId, key: id }]),
    ...endsOf(entry).map((key) => ({ index: byEnd, key })),
  ];
};

const remember = (list: DraftList, entry: Entry): void => {
  for (const { index, key } of indexesOf(list, entry)) {
    const there = index.get(key);
    if (there === undefined) index.set(key, [entry]);
    else there.push(entry);
  }
};

const forget = (list: DraftList, entry: Entry): void => {
  for (const { index, key } of indexesOf(list, entry)) {
    const there = index.get(key);
    const at = there?.indexOf(entry) ?? -1;
    if (at !== -1) there?.splice(at, 1);
  }
};

/** Puts `made` into `list` at `at`, in place of the `instead` entries there. */
const spliceIn = (list: DraftList, at: number, instead: number, ...made: readonly Entry[]) => {
  list.isChanged = true;
  for (const entry of list.entries.splice(at, instead, ...made)) forget(list, entry);
  for (const entry of made) remember(list, entry);
};

const draftOf = ({ frame, lists }: Pieces): Draft => {
  const drafted = (was: List | undefined): DraftList | undefined => {
    if (was === undefined) return undefined;
    const { entries, tail } = was;
    const [byId, byEnd] = [new Map<string, Entry[]>(), new Map<string, Entry[]>()];
    const list = { was, isChanged: false, entries: [...entries], tail, byId, byEnd };
    for (const entry of entries) remember(list, entry);
    return list;
  };
  return {
    frame,
    lists: { nodes: drafted(lists.nodes), edges: drafted(lists.edges) },
    read: undefined,
  };
};

/** The document `draft` came to. */
const documentIn = ({ frame, lists }: Draft): CanvasDocument => {
  const kept = (list: DraftList | undefined): List | undefined =>
    list?.isChanged === true ? { entries: list.entries, tail: list.tail } : list?.was;
  return documentOf({ frame, lists: { nodes: kept(lists.nodes), edges: kept(lists.edges) } });
};

const entriesOf = ({ lists }: Draft, name: ListName): readonly Entry[] =>
  lists[name]?.entries ?? [];

/** The entries at a key of an index. */
const at = (index: Map<string, Entry[]> | undefined, key: string): readonly Entry[] =>
  index?.get(key) ?? [];

/** Whether the file has a node with the id `id`, one Kushi cannot read too. */
const hasNode = ({ lists }: Draft, id: string): boolean => at(lists.nodes?.byId, id).length > 0;

/** Where the first entry with the id `id` is that `fits`; -1 for none. */
const placeWith = (
  list: DraftList | undefined,
  id: string,
  fits: (entry: Entry) => boolean,
): number => {
  const places = at(list?.byId, id)
    .filter(fits)
    .map((entry) => list?.entries.indexOf(entry) ?? -1);
  return places.length === 0 ? -1 : Math.min(...places);
};

/** Where the entry `id` that shows is. */
const placeOf = ({ lists }: Draft, name: ListName, id: string): number =>
  placeWith(lists[name], id, (entry) => shownId(entry) === id);

/** The list `name` of `draft`, an empty one made where the file had none. */
const listIn = (draft: Draft, name: ListName): DraftList => {
  const there = draft.lists[name];
  if (there !== undefined) return there;
  const { frame, lists } = draftOf(withList(draft, name));
  draft.frame = frame;
  draft.lists = lists;
  return lists[name] ?? panic(`the list ${name} was just made`);
};

/** Each step is made on `draft`, and gives the step back. */
const putIn = (
  draft: Draft,
  { list: name, raw, ends, after, index: wanted }: Extract<Step, { type: "put" }>,
): Result<Step, EditDoesNotFit> => {
  const list = listIn(draft, name);
  const { entries } = list;
  const made = entryOf(name, "", raw, valueOf(raw));
  const id = shownId(made);
  if (id !== undefined && placeOf(draft, name, id) !== -1) return misfit();
  if (!ends.every((end) => hasNode(draft, end))) return misfit();

  const counted = Math.min(wanted, entries.length);
  const counting = entries[counted - 1];
  const before =
    after === undefined || (counting !== undefined && stringIn(counting, "id") === after)
      ? -1
      : placeWith(list, after, () => true);
  const index = before === -1 ? counted : before + 1;

  const [first, second] = entries;
  if (first === undefined) {
    const { lead, tail } = spacingOf(draft, name);
    spliceIn(list, 0, 0, { ...made, lead });
    list.tail = tail;
  } else {
    const between = second?.lead ?? `,${first.lead}`;
    if (index === 0) {
      spliceIn(list, 0, 1, { ...made, lead: first.lead }, { ...first, lead: between });
    } else {
      const lead = (entries[index] ?? entries.at(-1))?.lead ?? between;
      // The only one had no comma before it.
      spliceIn(list, index, 0, { ...made, lead: lead.includes(",") ? lead : between });
    }
  }
  return ok({ type: "take", list: name, raw, index });
};

const takeOut = (
  draft: Draft,
  { list: name, raw, index: counted }: Extract<Step, { type: "take" }>,
): Result<Step, EditDoesNotFit> => {
  const list = draft.lists[name];
  if (list === undefined) return misfit();
  const { entries } = list;
  const isSame = (entry: Entry) => entry.raw === raw;
  const there = entries[counted];
  const isThere = there !== undefined && isSame(there);
  const value = isThere ? there.value : valueOf(raw);
  const id = isRecord(value) && typeof value["id"] === "string" ? value["id"] : undefined;
  // Counted from where it was; written anew elsewhere, it is known by its id, and must hold the same.
  const same = isThere
    ? counted
    : id === undefined
      ? entries.findIndex(isSame)
      : placeWith(list, id, isSame);
  const index = same !== -1 || id === undefined ? same : placeOf(draft, name, id);
  const entry = entries[index];
  if (entry === undefined || (!isSame(entry) && !isSameJson(entry.value, value))) return misfit();
  const before = entries[index - 1];
  const back: Step = {
    type: "put",
    list: name,
    raw: entry.raw,
    index,
    after: before === undefined ? undefined : stringIn(before, "id"),
    ends: name === "edges" ? endsOf(entry).filter((end) => hasNode(draft, end)) : [],
  };
  const next = entries[index + 1];
  if (index === 0 && next !== undefined) {
    spliceIn(list, 0, 2, { ...next, lead: entry.lead });
  } else {
    spliceIn(list, index, 1);
  }
  if (entries.length === 0) list.tail = "";
  // An edge somebody drew to it since would be left with no end.
  const isLeft =
    name === "nodes" &&
    id !== undefined &&
    !hasNode(draft, id) &&
    at(draft.lists.edges?.byEnd, id).length > 0;
  return isLeft ? misfit() : ok(back);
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

/** The members of `entry`, read once for all that one edit asks of it. */
const membersIn = (draft: Draft, entry: Entry): readonly Member[] => {
  if (draft.read?.entry !== entry) draft.read = { entry, members: membersOf(entry.raw) };
  return draft.read.members;
};

/** What `entry` has at `key`, as it is written: the last one where the key comes twice, which is the one read. */
const fieldOf = (draft: Draft, entry: Entry, key: string): string | undefined => {
  const member = membersIn(draft, entry).findLast((each) => each.key === key);
  return member && entry.raw.slice(member.value.from, member.value.to);
};

const setFields = (
  draft: Draft,
  { list: name, id, fields }: Extract<Step, { type: "set" }>,
): Result<Step, EditDoesNotFit> => {
  const list = draft.lists[name];
  const place = placeOf(draft, name, id);
  const entry = list?.entries[place];
  if (list === undefined || entry === undefined) return misfit();
  let { raw } = entry;
  /** What `raw` holds, without reading all of it again. */
  const value: Record<string, unknown> = isRecord(entry.value) ? { ...entry.value } : {};
  const back: FieldStep[] = [];
  for (const whole of Map.groupBy(fields, ({ key }) => wholeOf(key)[0]).values()) {
    const found = whole.map(({ key, was, now }) => {
      const is = fieldOf(draft, entry, key);
      return { key, was, now, is, isSo: isSameValue(is, now) };
    });
    // So elsewhere already.
    if (found.every(({ isSo }) => isSo)) continue;
    if (!found.every(({ is, was }) => isSameValue(is, was))) return misfit();
    for (const { key, now, is, isSo } of found) {
      back.push({ key, was: now, now: is });
      if (isSo) continue;
      const read = now === undefined ? undefined : valueOf(now);
      if ((key === "fromNode" || key === "toNode") && now !== undefined) {
        if (typeof read !== "string" || !hasNode(draft, read)) return misfit();
      }
      raw = withMember(raw, key, now, raw === entry.raw ? membersIn(draft, entry) : undefined);
      if (now === undefined) Reflect.deleteProperty(value, key);
      else value[key] = read;
    }
  }
  const made = entryOf(name, entry.lead, raw, value);
  // It could not be read any more, and would be gone from the canvas.
  if (shownId(made) !== id) return misfit();
  spliceIn(list, place, 1, made);
  return ok({ type: "set", list: name, id, fields: back });
};

const stepOn = (draft: Draft, step: Step): Result<Step, EditDoesNotFit> => {
  switch (step.type) {
    case "put":
      return putIn(draft, step);
    case "take":
      return takeOut(draft, step);
    case "set":
      return setFields(draft, step);
    default:
      return unreachable(step);
  }
};

// Edits as steps ----------------------------------------------------------------------

/**
 * Those of `fields` that say something else than `entry` does, with the
 * others each is one value with (`wholeOf`), which stay as they are.
 */
const changing = (draft: Draft, entry: Entry, fields: readonly Field[]): readonly FieldStep[] => {
  const set = fields.map(([key, now]): FieldStep => ({
    key,
    was: fieldOf(draft, entry, key),
    now,
  }));
  const changed = set.filter(({ was, now }) => !isSameValue(was, now));
  const beside = WHOLES.filter((keys) => changed.some(({ key }) => keys.includes(key)))
    .flat()
    .filter((key) => changed.every((field) => field.key !== key));
  return [
    ...changed,
    ...beside.map((key) => {
      const is = fieldOf(draft, entry, key);
      return { key, was: is, now: is };
    }),
  ];
};

/** The step putting an entry with `fields` at `index` of the list `name`. */
const putStep = (
  draft: Draft,
  name: ListName,
  fields: readonly Field[],
  index: number,
  ends: readonly string[] = [],
): Step => {
  const before = entriesOf(draft, name)[index - 1];
  const after = before === undefined ? undefined : stringIn(before, "id");
  const raw = written(fields, entryStyle(draft, name));
  return { type: "put", list: name, raw, index, after, ends };
};

const addNodeSteps = (draft: Draft, node: CanvasNode): Result<readonly Step[], EditDoesNotFit> => {
  const { id, rect } = node;
  const fields = nodeFields(node);
  if (hasNode(draft, id) || nodeOf(valueOf(written(fields))) === undefined) return misfit();
  const entries = entriesOf(draft, "nodes");
  const index =
    node.kind === "group"
      ? entries.findLastIndex(
          (each) => each.node?.kind === "group" && holds(each.node.rect, rect),
        ) + 1
      : entries.length;
  return ok([putStep(draft, "nodes", fields, index)]);
};

const addEdgeSteps = (draft: Draft, edge: Edge): Result<readonly Step[], EditDoesNotFit> => {
  const entries = entriesOf(draft, "edges");
  const taken = entries.some((entry) => stringIn(entry, "id") === edge.id);
  const ends = [edge.from.node, edge.to.node];
  // An edge at a node that does not show would not show either.
  if (taken || ends.some((end) => placeOf(draft, "nodes", end) === -1)) return misfit();
  return ok([putStep(draft, "edges", edgeFields(edge), entries.length, ends)]);
};

const changeNodeSteps = (
  draft: Draft,
  id: string,
  to: NodeChange,
): Result<readonly Step[], EditDoesNotFit> => {
  const entry = entriesOf(draft, "nodes")[placeOf(draft, "nodes", id)];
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
  return ok([{ type: "set", list: "nodes", id, fields: changing(draft, entry, fields) }]);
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
  draft: Draft,
  id: string,
  to: EdgeChange,
): Result<readonly Step[], EditDoesNotFit> => {
  const entry = entriesOf(draft, "edges")[placeOf(draft, "edges", id)];
  const edge = entry?.edge;
  if (entry === undefined || edge === undefined) return misfit();
  const ends = [to.from?.node, to.to?.node].filter((end) => end !== undefined);
  if (ends.some((end) => placeOf(draft, "nodes", end) === -1)) return misfit();
  const fields: Field[] = [
    ...endChange("from", edge.from, to.from),
    ...endChange("to", edge.to, to.to),
  ];
  if (isOtherColor(edge.color, to.color)) fields.push(["color", optional(to.color)]);
  if (to.label !== undefined && to.label !== edge.label) fields.push(["label", optional(to.label)]);
  return ok([{ type: "set", list: "edges", id, fields: changing(draft, entry, fields) }]);
};

const removeSteps = (
  draft: Draft,
  name: ListName,
  id: string,
): Result<readonly Step[], EditDoesNotFit> => {
  const index = placeOf(draft, name, id);
  const entry = entriesOf(draft, name)[index];
  if (entry === undefined) return misfit();
  const take: Step = { type: "take", list: name, raw: entry.raw, index };
  // Another node with the same id takes over the edges.
  const isShared = at(draft.lists.nodes?.byId, id).length > 1;
  if (name === "edges" || isShared) return ok([take]);
  // Those that do not show, as their other end is not there, go too. From the last, as each moves those after it.
  const edges = at(draft.lists.edges?.byEnd, id)
    .map((edge): Step & { type: "take" } => {
      const place = entriesOf(draft, "edges").indexOf(edge);
      return { type: "take", list: "edges", raw: edge.raw, index: place };
    })
    .toSorted((one, other) => other.index - one.index);
  return ok([...edges, take]);
};

const stepsOf = (draft: Draft, edit: CanvasEdit): Result<readonly Step[], EditDoesNotFit> => {
  switch (edit.type) {
    case "addNode":
      return addNodeSteps(draft, edit.node);
    case "changeNode":
      return changeNodeSteps(draft, edit.id, edit.to);
    case "removeNode":
      return removeSteps(draft, "nodes", edit.id);
    case "addEdge":
      return addEdgeSteps(draft, edit.edge);
    case "changeEdge":
      return changeEdgeSteps(draft, edit.id, edit.to);
    case "removeEdge":
      return removeSteps(draft, "edges", edit.id);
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
    const draft = draftOf(document.pieces);
    const done: Step[] = [];
    const back: Step[] = [];
    for (const edit of edits) {
      for (const step of yield* stepsOf(draft, edit)) {
        if (step.type === "set" && step.fields.length === 0) continue;
        back.push(yield* stepOn(draft, step));
        done.push(step);
      }
    }
    const after = done.length === 0 ? document : documentIn(draft);
    return {
      document: after,
      undo: { exact: { after, before: document }, steps: back.toReversed(), done },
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
    const draft = draftOf(document.pieces);
    const back: Step[] = [];
    for (const step of steps) back.push(yield* stepOn(draft, step));
    const after = documentIn(draft);
    return {
      document: after,
      undo: { exact: { after, before: document }, steps: back.toReversed(), done: steps },
    };
  });
};

/** Two settings of the same thing's fields as one, without those that are what they were again. */
const joinedFields = (
  first: readonly FieldStep[],
  next: readonly FieldStep[],
): readonly FieldStep[] => {
  const fields = [
    ...first.map(({ key, was, now }, index) => {
      // The same fields in the same order, for the same change over and over.
      const beside = next[index];
      const later = beside?.key === key ? beside : next.find((field) => field.key === key);
      return { key, was, now: later === undefined ? now : later.now };
    }),
    ...next.filter(({ key }) => first.every((field) => field.key !== key)),
  ];
  const changed = fields.filter(({ was, now }) => was !== now).map(({ key }) => key);
  return fields.filter(({ key }) => wholeOf(key).some((each) => changed.includes(each)));
};

/**
 * `earliest` and then `latest`, those that set fields of the same thing as one, from what
 * the first found to what the last leaves: a key held down moves the same
 * cards over and over. Not across one put in or taken out, which may be what
 * the others are about.
 */
const joinedSteps = (earliest: readonly Step[], latest: readonly Step[]): readonly Step[] => {
  const joined: Step[] = [];
  const places = { nodes: new Map<string, number>(), edges: new Map<string, number>() };
  const add = (step: Step) => {
    if (step.type !== "set") {
      places.nodes.clear();
      places.edges.clear();
      joined.push(step);
      return;
    }
    const place = places[step.list].get(step.id) ?? joined.length;
    const earlier = joined[place];
    places[step.list].set(step.id, place);
    joined[place] =
      earlier?.type === "set"
        ? { ...step, fields: joinedFields(earlier.fields, step.fields) }
        : step;
  };
  earliest.forEach(add);
  latest.forEach(add);
  return joined.filter((step) => step.type !== "set" || step.fields.length > 0);
};

/** Undoes two changes made one after the other, `first` and then `next`, as one. */
export const joinedUndo = (first: CanvasUndo, next: CanvasUndo): CanvasUndo => ({
  exact:
    first.exact !== undefined && first.exact.after === next.exact?.before
      ? { after: next.exact.after, before: first.exact.before }
      : undefined,
  steps: joinedSteps(next.steps, first.steps),
  done: joinedSteps(first.done, next.done),
});

// Files that move ------------------------------------------------------------------------

/** Where the file a canvas names as `file` is once a move is made; undefined when the move leaves it. */
export type MovedTo = (file: string) => string | undefined;

/** What a move of files makes of a canvas. */
export type CanvasMove = {
  /** Where the files its nodes name go. */
  readonly fileTo: MovedTo;
  /** What to write over in the text of a text card, for its links to point where they did: in order, none overlapping. */
  readonly linksIn: (text: string) => readonly TextEdit[];
};

/** The field a node names a file of the vault by, and what it holds. */
const fileNamedIn = (
  value: unknown,
): { readonly key: "file" | "background"; readonly file: string } | undefined => {
  if (!isRecord(value)) return undefined;
  const key = value["type"] === "file" ? "file" : "background";
  const file = value["type"] === "file" || value["type"] === "group" ? value[key] : undefined;
  return typeof file === "string" ? { key, file } : undefined;
};

/** What the text card `value` says; undefined for any other node. */
const cardTextIn = (value: unknown): string | undefined => {
  const text = isRecord(value) && value["type"] === "text" ? value["text"] : undefined;
  return typeof text === "string" ? text : undefined;
};

/** `raw`, the JSON of what a node has at `key`, once `move` is made: `raw` itself when that leaves it. */
const fieldMoved = (key: string, raw: string, { fileTo, linksIn }: CanvasMove): string => {
  if (key !== "file" && key !== "background" && key !== "text") return raw;
  const value = valueOf(raw);
  if (typeof value !== "string") return raw;
  if (key === "text") return withStringEdited(raw, linksIn(value));
  const moved = fileTo(value);
  return moved === undefined || moved === value ? raw : jsonOf(moved);
};

/** Whether `move` changes the node `value`. */
const isMoved = (value: unknown, { fileTo, linksIn }: CanvasMove): boolean => {
  const text = cardTextIn(value);
  if (text !== undefined) return linksIn(text).length > 0;
  const file = fileNamedIn(value)?.file;
  return file !== undefined && (fileTo(file) ?? file) !== file;
};

/** The node `raw` once `move` is made: `raw` itself when that leaves it. */
const nodeMoved = (raw: string, move: CanvasMove): string => {
  const value = valueOf(raw);
  const key = cardTextIn(value) === undefined ? fileNamedIn(value)?.key : "text";
  const members = membersOf(raw);
  const field = members.findLast((member) => member.key === key)?.value;
  if (key === undefined || field === undefined) return raw;
  return withMember(raw, key, fieldMoved(key, raw.slice(field.from, field.to), move), members);
};

/**
 * `document` with the files its nodes name, and those its text cards link
 * to, where they moved: `document` itself when none did. Not an edit, so there is nothing to undo; what was
 * done before it is to be undone with `undoAfterMove`.
 */
export const documentAfterMove = (document: CanvasDocument, move: CanvasMove): CanvasDocument => {
  const { nodes } = document.pieces.lists;
  if (nodes === undefined) return document;
  if (!nodes.entries.some(({ value }) => isMoved(value, move))) return document;
  const entries = nodes.entries.map((entry) => {
    if (!isMoved(entry.value, move)) return entry;
    const raw = nodeMoved(entry.raw, move);
    return entryOf("nodes", entry.lead, raw, valueOf(raw));
  });
  const { frame, lists } = document.pieces;
  return documentOf({ frame, lists: { ...lists, nodes: { entries, tail: nodes.tail } } });
};

/** The files `undo` puts back on the canvas, by the paths it has them. */
export const filesPutBack = ({ steps }: CanvasUndo): readonly string[] =>
  steps.flatMap((step) => {
    if (step.list === "edges" || step.type === "take") return [];
    if (step.type === "put") return fileNamedIn(valueOf(step.raw))?.file ?? [];
    return step.fields.flatMap(({ key, now }) => {
      const file =
        now !== undefined && (key === "file" || key === "background") ? valueOf(now) : undefined;
      return typeof file === "string" ? file : [];
    });
  });

/** `undo` for the document `documentAfterMove` gave: it brings back no path or link from before the move. The same when it has none of the files that moved. */
export const undoAfterMove = (undo: CanvasUndo, move: CanvasMove): CanvasUndo => {
  const valueAfter = (key: string, raw: string | undefined): string | undefined =>
    raw === undefined ? undefined : fieldMoved(key, raw, move);
  const stepAfter = (step: Step): Step => {
    if (step.list === "edges") return step;
    if (step.type !== "set") {
      const raw = nodeMoved(step.raw, move);
      return raw === step.raw ? step : { ...step, raw };
    }
    const fields = step.fields.map((field) => {
      const { key } = field;
      const [was, now] = [valueAfter(key, field.was), valueAfter(key, field.now)];
      return was === field.was && now === field.now ? field : { ...field, was, now };
    });
    return fields.every((field, index) => field === step.fields[index])
      ? step
      : { ...step, fields };
  };
  const steps = undo.steps.map(stepAfter);
  const done = undo.done.map(stepAfter);
  const isSame =
    steps.every((step, index) => step === undo.steps[index]) &&
    done.every((step, index) => step === undo.done[index]);
  return isSame ? undo : { exact: undefined, steps, done };
};

/**
 * `text`, a `.canvas` file's, with the files its nodes name, and those its
 * text cards link to, where they moved, every other byte as it was: `text` itself when none did, or when it
 * is no canvas.
 */
export const canvasTextAfterMove = (text: string, move: CanvasMove): string => {
  const parsed = parseJson(text);
  if (parsed._tag === "Err" || !isRecord(parsed.value)) return text;
  const { nodes } = parsed.value;
  // Most name nothing that moved: then the text need not be taken apart.
  if (!Array.isArray(nodes) || !nodes.some((node) => isMoved(node, move))) return text;
  const opened = openDocument(text);
  return opened._tag === "Ok" ? documentText(documentAfterMove(opened.value, move)) : text;
};
