/** A layout as text, for this device to keep, and what is read of it again. */
import { parseJson } from "../../lib/json/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { err, fail, gen, mapError, ok, type Result } from "../../lib/result/index.ts";
import {
  type Direction,
  joined,
  type LayoutNode,
  type NodeId,
  type PaneLayout,
  panesOf,
  type Part,
  wholeOf,
} from "./layout.ts";
import type { Day } from "../tasks/index.ts";
import type { ItemParams, PaneItem } from "./pane-item.ts";

const VERSION = 1;

/** The text is no layout this version of Kushi understands: another version's, or damaged. */
export class UnreadableLayout {
  readonly _tag = "UnreadableLayout";
}

export const writeLayout = ({ root, used, next }: PaneLayout): string =>
  JSON.stringify({ version: VERSION, root, used, next });

const unreadable = <T>(): Result<T, UnreadableLayout> => err(new UnreadableLayout());

const isId = (value: unknown): value is NodeId => Number.isSafeInteger(value);

const parseParams = (value: unknown): Result<ItemParams, UnreadableLayout> => {
  if (!isRecord(value)) return unreadable();
  const params: [string, string][] = [];
  for (const [name, param] of Object.entries(value)) {
    if (typeof param !== "string") return unreadable();
    params.push([name, param]);
  }
  return ok(Object.fromEntries(params));
};

/**
 * The task page as it is written. Until 2026-12 it showed 一週 as well, with
 * the params `view`: that is a thing of its own now, and of no day then, so
 * it is the week of `today`.
 */
const taskPageOf = ({ view, ...params }: ItemParams, today: Day): PaneItem => {
  if (view === "week") return { kind: "week", day: today };
  return Object.keys(params).length === 0 ? { kind: "tasks" } : { kind: "tasks", params };
};

const parseItem = (value: unknown, today: Day): Result<PaneItem, UnreadableLayout> =>
  gen(function* () {
    if (!isRecord(value)) return yield* fail(new UnreadableLayout());
    const { kind, path, day, month } = value;
    const more =
      value["params"] === undefined ? {} : { params: yield* parseParams(value["params"]) };
    switch (kind) {
      case "file":
      case "folder":
      case "history":
        if (typeof path === "string") return { kind, path, ...more };
        break;
      case "day":
      case "week":
        if (typeof day === "string") return { kind, day, ...more };
        break;
      case "month":
        if (typeof month === "string") return { kind, month, ...more };
        break;
      case "tasks":
        return taskPageOf(more.params ?? {}, today);
      case "settings":
      case "activity":
      case "trash":
      case "start":
      case "notFound":
        return { kind, ...more };
      default:
        break;
    }
    return yield* fail(new UnreadableLayout());
  });

const isDirection = (value: unknown): value is Direction => value === "row" || value === "column";

const parsePart = (value: unknown, today: Day): Result<Part, UnreadableLayout> =>
  gen(function* () {
    if (!isRecord(value)) return yield* fail(new UnreadableLayout());
    const { share } = value;
    if (typeof share !== "number" || !(share > 0) || !Number.isFinite(share)) {
      return yield* fail(new UnreadableLayout());
    }
    return { node: yield* parseNode(value["node"], today), share };
  });

const parseNode = (value: unknown, today: Day): Result<LayoutNode, UnreadableLayout> =>
  gen(function* () {
    if (!isRecord(value) || !isId(value["id"])) return yield* fail(new UnreadableLayout());
    const { kind, id, items, shown, direction, parts } = value;
    if (kind === "pane" && Array.isArray(items) && isId(shown) && shown in items) {
      const read: PaneItem[] = [];
      for (const item of items) read.push(yield* parseItem(item, today));
      return { kind, id, items: read, shown };
    }
    if (kind === "split" && isDirection(direction) && Array.isArray(parts) && parts.length > 1) {
      const read: Part[] = [];
      for (const part of parts) read.push(yield* parsePart(part, today));
      const node = joined(id, direction, wholeOf(read));
      if (node !== undefined) return node;
    }
    return yield* fail(new UnreadableLayout());
  });

const idsIn = (node: LayoutNode): readonly NodeId[] =>
  node.kind === "pane" ? [node.id] : [node.id, ...node.parts.flatMap((part) => idsIn(part.node))];

/** The layout `text` has, as `writeLayout` wrote it, now or in an earlier version (`taskPageOf`). */
export const parseLayout = (text: string, today: Day): Result<PaneLayout, UnreadableLayout> =>
  gen(function* () {
    const value = yield* mapError(parseJson(text), () => new UnreadableLayout());
    if (!isRecord(value) || value["version"] !== VERSION) {
      return yield* fail(new UnreadableLayout());
    }
    const root = yield* parseNode(value["root"], today);
    const { used, next } = value;
    const ids = idsIn(root);
    if (!Array.isArray(used) || !used.every(isId) || !isId(next)) {
      return yield* fail(new UnreadableLayout());
    }
    const layout: PaneLayout = { root, used, next: Math.max(next, ...ids.map((id) => id + 1)) };
    const panes = new Set(panesOf(layout).map((pane) => pane.id));
    const isSound =
      new Set(ids).size === ids.length &&
      used.length === panes.size &&
      new Set(used).size === used.length &&
      used.every((id) => panes.has(id));
    return isSound ? layout : yield* fail(new UnreadableLayout());
  });
