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
  /** What it is found by: a note's title or name, another file's name with its extension, a group's. */
  readonly name: string;
  /** The file name of a note whose `name` is its title, when that is another: it is found by this too. */
  readonly fileName?: string;
  /** The section of the note it shows, as its card has it after the name: ` › 章節`; "" when it shows it all. */
  readonly section: string;
  /** The folder of its file, where files of the name are in more than one: `/` for the top. */
  readonly folder?: string;
  /** The name of the group a card lies in, when it has one. */
  readonly group?: string;
  /** Which it is from the top, from 1 on, where all that leaves several alike. */
  readonly nth?: number;
};

/** The most listed at once. */
const FOUND_LIMIT = 30;

const folderAsShown = (file: string): string => {
  const slash = file.lastIndexOf("/");
  return slash === -1 ? "/" : file.slice(0, slash);
};

type Named = {
  readonly node: FileCard | Group;
  readonly name: string;
  readonly fileName: string | undefined;
  readonly section: string;
  /** The file's folder; "" for a group. */
  readonly folder: string;
};

/** What the note of a file a canvas names is called (筆記標題), when not by its file name. */
type TitleOf = (file: string) => string | undefined;

const namedIn = (canvas: Canvas, titleOf: TitleOf): readonly Named[] =>
  canvas.nodes.flatMap((node): Named[] => {
    if (node.kind === "group") {
      return node.label.trim() === ""
        ? []
        : [{ node, name: node.label, fileName: undefined, section: "", folder: "" }];
    }
    // A text has no name but its content, which is not searched; an address is none.
    if (node.kind !== "file") return [];
    const base = baseNameOf(node.file);
    const name = titleOf(node.file) ?? base;
    return [
      {
        node,
        name,
        fileName: matchKey(name) === matchKey(base) ? undefined : base,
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
 * All that can be found on `canvas`, each with what tells it from others of
 * its name.
 */
export const findablesIn = (
  canvas: Canvas,
  titleOf: TitleOf = () => undefined,
): readonly Findable[] => {
  const named = namedIn(canvas, titleOf).toSorted(inOrder);
  const folders = new Map<string, Set<string>>();
  for (const { node, name, folder } of named) {
    if (node.kind === "group") continue;
    const key = matchKey(name);
    folders.set(key, (folders.get(key) ?? new Set()).add(matchKey(folder)));
  }
  const groupOf = groupFinder(canvas);
  const found = named.map(({ node, name, fileName, section, folder }): Findable => {
    const { id } = node;
    if (node.kind === "group") return { id, kind: "group", name, section };
    const group = groupOf(node.rect)?.label.trim() ?? "";
    return {
      id,
      kind: isNote(node.file) ? "note" : "file",
      name,
      ...(fileName === undefined ? {} : { fileName }),
      section,
      ...((folders.get(matchKey(name))?.size ?? 0) > 1 ? { folder } : {}),
      ...(group === "" ? {} : { group }),
    };
  });
  const saidOf = ({ kind, name, fileName, section, folder, group }: Findable) =>
    JSON.stringify([kind, name, fileName, section, folder, group]);
  const alike = Map.groupBy(found, saidOf);
  return found.map((each) => {
    const same = alike.get(saidOf(each)) ?? [];
    return same.length < 2 ? each : { ...each, nth: same.indexOf(each) + 1 };
  });
};

type CanvasSearch = {
  /** The best of what has the name `query`, and how much has in all; nothing for nothing typed. */
  readonly search: (query: string) => {
    readonly found: readonly NamedFound<Findable>[];
    readonly total: number;
  };
};

/** A search over what is on `canvas`, made once for it. It ranks as the quick switcher does. */
export const createCanvasSearch = (canvas: Canvas, titleOf?: TitleOf): CanvasSearch => {
  const names = createNameSearch(findablesIn(canvas, titleOf), ({ name }) => name, {
    limit: FOUND_LIMIT,
    placeOf: ({ fileName = "" }) => fileName,
  });
  return {
    search: (query) => (query.trim() === "" ? { found: [], total: 0 } : names.search(query)),
  };
};
