/**
 * A canvas (白板) as its `.canvas` file holds it, in JSON Canvas 1.0
 * (https://jsoncanvas.org/spec/1.0/). Reading keeps going past what it does
 * not know: a newer app may have written fields and kinds of nodes Kushi has
 * never seen, and the rest is still worth showing.
 */
import { parseJson } from "../../lib/json/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { err, ok, type Result, unreachable } from "../../lib/result/index.ts";
import { nameOf, withoutNoteExtension } from "../vault/index.ts";
import type { Rect } from "./geometry.ts";

/** One of the six colours a canvas names by number, or any other as `#rrggbb` or `#rgb`, in lower case. */
export type CanvasColor = string;

/** What every node has. */
type NodeBase = {
  readonly id: string;
  /** Where it is, in canvas coordinates: pixels at a zoom of 1. */
  readonly rect: Rect;
  readonly color: CanvasColor | undefined;
};

export type TextCard = NodeBase & { readonly kind: "text"; readonly text: string };

export type FileCard = NodeBase & {
  readonly kind: "file";
  /** The path from the vault's root, as written: there may be no such file. */
  readonly file: string;
  /** The heading or the block to show from, starting with `#`. */
  readonly subpath: string | undefined;
};

export type LinkCard = NodeBase & {
  readonly kind: "link";
  /** As written: never followed but through `openableUrl`. */
  readonly url: string;
};

/** Something on the canvas (卡片); JSON Canvas calls it a node. */
export type Card = TextCard | FileCard | LinkCard;

const BACKGROUND_STYLES = ["cover", "ratio", "repeat"] as const;

/** How a group's image fills it: covering it, whole with its own proportions, or as tiles. */
export type BackgroundStyle = (typeof BACKGROUND_STYLES)[number];

/** A named area (群組). */
export type Group = NodeBase & {
  readonly kind: "group";
  readonly label: string;
  /** The path of an image in the vault, as written. */
  readonly background: { readonly file: string; readonly style: BackgroundStyle } | undefined;
};

export type CanvasNode = Card | Group;

/** The sides of a card or a group an edge can be at. */
export const SIDES = ["top", "right", "bottom", "left"] as const;

export type Side = (typeof SIDES)[number];

export type EdgeEnd = {
  /** The id of the card or the group it is at. */
  readonly node: string;
  /** Undefined when the file leaves it to the app. */
  readonly side: Side | undefined;
  readonly arrow: boolean;
};

/** A line between two cards or groups (連線). */
export type Edge = {
  readonly id: string;
  readonly from: EdgeEnd;
  readonly to: EdgeEnd;
  readonly color: CanvasColor | undefined;
  readonly label: string;
};

export type Canvas = {
  /** From the one at the bottom to the one on top. */
  readonly nodes: readonly CanvasNode[];
  /** Each between two of `nodes`. */
  readonly edges: readonly Edge[];
};

/** The text of a `.canvas` file is not a canvas Kushi can read. */
export class NotACanvas {
  readonly _tag = "NotACanvas";
}

type Fields = Readonly<Record<string, unknown>>;

const textAt = (fields: Fields, key: string): string | undefined => {
  const value = fields[key];
  return typeof value === "string" ? value : undefined;
};

const numberAt = (fields: Fields, key: string): number | undefined => {
  const value = fields[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

/** `value` when it is one of `known`. */
const oneOf = <Known extends string>(known: readonly Known[], value: unknown): Known | undefined =>
  known.find((each) => each === value);

const colorAt = (fields: Fields): CanvasColor | undefined => {
  const color = textAt(fields, "color");
  if (color === undefined) return undefined;
  return /^(?:[1-6]|#(?:[\da-f]{3}|[\da-f]{6}))$/iu.test(color) ? color.toLowerCase() : undefined;
};

/**
 * How far from the middle a node may lie, and how large it may be, in canvas
 * pixels: many times what anyone draws. Past it numbers lose their
 * precision, and one such node would leave nothing of the rest in sight.
 */
const FARTHEST = 1_000_000;

const rectOf = (fields: Fields): Rect | undefined => {
  const x = numberAt(fields, "x");
  const y = numberAt(fields, "y");
  const width = numberAt(fields, "width");
  const height = numberAt(fields, "height");
  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return undefined;
  }
  if (width < 0 || height < 0) return undefined;
  if (Math.max(Math.abs(x), Math.abs(y), width, height) > FARTHEST) return undefined;
  return { x, y, width, height };
};

/** The node `value`, as JSON gave it, is, or undefined when it is of no known kind, lacks what its kind needs, or lies too far away. */
export const nodeOf = (value: unknown): CanvasNode | undefined => {
  if (!isRecord(value)) return undefined;
  const id = textAt(value, "id");
  const rect = rectOf(value);
  if (id === undefined || rect === undefined) return undefined;
  const base = { id, rect, color: colorAt(value) };
  switch (value["type"]) {
    case "text":
      return { ...base, kind: "text", text: textAt(value, "text") ?? "" };
    case "file": {
      const file = textAt(value, "file");
      if (file === undefined) return undefined;
      return { ...base, kind: "file", file, subpath: textAt(value, "subpath") };
    }
    case "link": {
      const url = textAt(value, "url");
      return url === undefined ? undefined : { ...base, kind: "link", url };
    }
    case "group": {
      const file = textAt(value, "background");
      const style = oneOf(BACKGROUND_STYLES, value["backgroundStyle"]) ?? "cover";
      const background = file === undefined ? undefined : { file, style };
      return { ...base, kind: "group", label: textAt(value, "label") ?? "", background };
    }
    default:
      return undefined;
  }
};

/** The end of an edge called `name`, with an arrow when the file does not say: only `to` has one then. */
const endOf = (fields: Fields, name: "from" | "to"): EdgeEnd | undefined => {
  const node = textAt(fields, `${name}Node`);
  if (node === undefined) return undefined;
  const end = oneOf(["none", "arrow"], fields[`${name}End`]) ?? (name === "to" ? "arrow" : "none");
  return { node, side: oneOf(SIDES, fields[`${name}Side`]), arrow: end === "arrow" };
};

/** The edge `value`, as JSON gave it, is, or undefined when it lacks an id or an end. */
export const edgeOf = (value: unknown): Edge | undefined => {
  if (!isRecord(value)) return undefined;
  const id = textAt(value, "id");
  const from = endOf(value, "from");
  const to = endOf(value, "to");
  if (id === undefined || from === undefined || to === undefined) return undefined;
  return { id, from, to, color: colorAt(value), label: textAt(value, "label") ?? "" };
};

/** The first only of those of `items` sharing an id. */
const firstOfEach = <Item extends { readonly id: string }>(
  items: readonly Item[],
): readonly Item[] => {
  const byId = new Map<string, Item>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()];
};

/**
 * The canvas of the `nodes` and the `edges` a file has that can be read, in
 * its order: the first only of those sharing an id, and no edge to a node
 * that is not there.
 */
export const canvasOf = (nodes: readonly CanvasNode[], edges: readonly Edge[]): Canvas => {
  const shown = firstOfEach(nodes);
  const ids = new Set(shown.map(({ id }) => id));
  return {
    nodes: shown,
    edges: firstOfEach(edges).filter(({ from, to }) => ids.has(from.node) && ids.has(to.node)),
  };
};

/**
 * The canvas `text`, a `.canvas` file's, holds. An empty file is an empty
 * canvas, as Obsidian creates it. NotACanvas when it is not JSON, or not a
 * canvas as a whole; a node or an edge that cannot be read is left out, as
 * is an edge to a node that is not there.
 */
export const parseCanvas = (text: string): Result<Canvas, NotACanvas> => {
  // `trim` takes a BOM too.
  if (text.trim() === "") return ok({ nodes: [], edges: [] });
  const parsed = parseJson(text);
  if (parsed._tag === "Err" || !isRecord(parsed.value)) return err(new NotACanvas());
  const { nodes: rawNodes = [], edges: rawEdges = [] } = parsed.value;
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) return err(new NotACanvas());
  return ok(
    canvasOf(
      rawNodes.flatMap((value) => nodeOf(value) ?? []),
      rawEdges.flatMap((value) => edgeOf(value) ?? []),
    ),
  );
};

export const isCard = (node: CanvasNode): node is Card => node.kind !== "group";

/** What the file at `file` is called on a canvas: a note's name without `.md`, any other's whole. */
export const baseNameOf = (file: string): string => withoutNoteExtension(nameOf(file));

/** The headings down to the section a card shows, or its block; none when it shows all of the file. */
export const sectionsOf = ({ subpath }: FileCard): readonly string[] =>
  subpath?.split("#").filter((section) => section !== "") ?? [];

/** What a card is called: a note's name, or the `title` it goes by, with its section, another file's name, an address, or a text's first line; undefined for a text with nothing in it. */
export const cardName = (card: Card, title?: string): string | undefined => {
  switch (card.kind) {
    case "text": {
      const line = card.text.split("\n").find((each) => each.trim() !== "");
      return line?.replace(/^\s*#{1,6}\s+/u, "").trim();
    }
    case "file":
      return [title ?? baseNameOf(card.file), ...sectionsOf(card)].join(" › ");
    case "link":
      return card.url;
    default:
      return unreachable(card);
  }
};

/**
 * The address to open for a card's `url`, or undefined when it must not be
 * opened: only `http(s)`. A canvas may come from anyone, and an address such
 * as `javascript:` would run in Kushi.
 */
export const openableUrl = (url: string): string | undefined =>
  /^https?:\/\/[^\s/]/iu.test(url) ? url : undefined;
