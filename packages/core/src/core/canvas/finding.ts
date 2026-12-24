/** Finding a card or a group of a canvas (白板) by its name (找卡片). */
import { createNameSearch, type NamedFound } from "../links/index.ts";
import { compareNames, isNote, matchKey } from "../vault/index.ts";
import { baseNameOf, type Canvas, type FileCard, type Group, sectionsOf } from "./canvas-file.ts";
import { groupFinder } from "./on-canvas.ts";

/** A card of a file, or a group with a name, as it is found and listed. */
export type Findable = {
  /** The card's or the group's. */
  readonly id: string;
  readonly kind: "note" | "file" | "group";
  /** What it is found by: a note's name, another file's with its extension, a group's. */
  readonly name: string;
  /** The section of the note it shows, as its card has it after the name: ` › 章節`; "" when it shows it all. */
  readonly section: string;
  /** Where it is, to tell it from others of its name; "" when there is nothing to say. */
  readonly detail: string;
};

/** The most listed at once. */
export const FOUND_LIMIT = 30;

const folderAsShown = (file: string): string => {
  const slash = file.lastIndexOf("/");
  return slash === -1 ? "/" : file.slice(0, slash);
};

type Named = {
  readonly node: FileCard | Group;
  readonly name: string;
  readonly section: string;
  /** The file's folder; "" for a group. */
  readonly folder: string;
};

const namedIn = (canvas: Canvas): readonly Named[] =>
  canvas.nodes.flatMap((node): Named[] => {
    if (node.kind === "group") {
      return node.label.trim() === "" ? [] : [{ node, name: node.label, section: "", folder: "" }];
    }
    // A text has no name but its content, which is not searched; an address is none.
    if (node.kind !== "file") return [];
    return [
      {
        node,
        name: baseNameOf(node.file),
        section: sectionsOf(node)
          .map((each) => ` › ${each}`)
          .join(""),
        folder: folderAsShown(node.file),
      },
    ];
  });

/** By name, cards before groups, by folder and section, and then as one reads: from the top, from the left. */
const inOrder = (a: Named, b: Named): number =>
  compareNames(a.name, b.name) ||
  Number(a.node.kind === "group") - Number(b.node.kind === "group") ||
  compareNames(a.folder, b.folder) ||
  compareNames(a.section, b.section) ||
  a.node.rect.y - b.node.rect.y ||
  a.node.rect.x - b.node.rect.x;

/**
 * All that can be found on `canvas`. Its detail says the folder, where
 * files of the name are in more than one; the group it lies in; and, when
 * that leaves several alike, which of them it is.
 */
export const findablesIn = (canvas: Canvas): readonly Findable[] => {
  const named = namedIn(canvas).toSorted(inOrder);
  const folders = new Map<string, Set<string>>();
  for (const { node, name, folder } of named) {
    if (node.kind === "group") continue;
    const key = matchKey(name);
    folders.set(key, (folders.get(key) ?? new Set()).add(matchKey(folder)));
  }
  const groupOf = groupFinder(canvas);
  const found = named.map(({ node, name, section, folder }): Findable => {
    const where =
      node.kind === "group"
        ? ["群組"]
        : [
            (folders.get(matchKey(name))?.size ?? 0) > 1 ? folder : "",
            groupOf(node.rect)?.label.trim() ?? "",
          ];
    const detail = where.filter((each) => each !== "").join(" · ");
    const kind = node.kind === "file" && isNote(node.file) ? "note" : node.kind;
    return { id: node.id, kind, name, section, detail };
  });
  const alike = Map.groupBy(found, ({ kind, name, section, detail }) =>
    JSON.stringify([kind, name, section, detail]),
  );
  return found.map((each) => {
    const { id, kind, name, section, detail } = each;
    const same = alike.get(JSON.stringify([kind, name, section, detail])) ?? [];
    if (same.length < 2) return each;
    const which = `第 ${same.findIndex((other) => other.id === id) + 1} ${kind === "group" ? "個" : "張"}`;
    return { ...each, detail: detail === "" ? which : `${detail} · ${which}` };
  });
};

export type CanvasSearch = {
  /** The best of what has the name `query`, and how much has in all; nothing for nothing typed. */
  readonly search: (query: string) => {
    readonly found: readonly NamedFound<Findable>[];
    readonly total: number;
  };
};

/** A search over what is on `canvas`, made once for it. It ranks as the quick switcher does. */
export const createCanvasSearch = (canvas: Canvas): CanvasSearch => {
  const names = createNameSearch(findablesIn(canvas), ({ name }) => name, FOUND_LIMIT);
  return {
    search: (query) => (query.trim() === "" ? { found: [], total: 0 } : names.search(query)),
  };
};
