import type { VaultEntry } from "./vault.ts";

// `numeric` orders the numbers inside names by value: "2" before "10".
const collator = new Intl.Collator("zh-Hant", { numeric: true });

const byKindThenName = (a: VaultEntry, b: VaultEntry): number =>
  a.kind === b.kind ? collator.compare(a.name, b.name) : a.kind === "folder" ? -1 : 1;

/**
 * The tree as the file tree shows it: entries whose names start with a dot
 * (`.obsidian`, `.git`, `.kushi`) hidden, folders before files, names in
 * natural order, at every level.
 */
export const visibleTree = (entries: readonly VaultEntry[]): readonly VaultEntry[] =>
  entries
    .filter((entry) => !entry.name.startsWith("."))
    .map((entry) =>
      entry.kind === "folder" ? { ...entry, children: visibleTree(entry.children) } : entry,
    )
    .toSorted(byKindThenName);
