// The file list (檔案清單) a client keeps on its device: listed once, then
// brought up to date with the server's change log instead of listing again.
import { isNote, isWithin, movedAlong, type NotePath } from "../core/vault/index.ts";
import { unreachable } from "../lib/result/index.ts";
import { type ChangeEvent, type ListEntry, modifiedAtAfter, withTitle } from "./protocol.ts";

/** `entry` at `path`, where what is no note has no title. */
const movedTo = (entry: ListEntry, path: NotePath): ListEntry => {
  if (entry.kind === "folder" || isNote(path)) return { ...entry, path };
  const { title: _title, ...rest } = entry;
  return { ...rest, path };
};

/** Applies one change to `entries`, the file list by path, in place. */
export const applyChange = (entries: Map<string, ListEntry>, change: ChangeEvent): void => {
  switch (change.type) {
    case "create":
      entries.set(change.entry.path, change.entry);
      return;
    case "write": {
      // A title not told is not the one it had: another text may say another.
      const { path, version, hash, title } = change;
      entries.set(path, {
        kind: "file",
        path,
        version,
        hash,
        ...modifiedAtAfter(change, entries.get(path)),
        ...withTitle(title),
      });
      return;
    }
    case "delete":
      entries.delete(change.path);
      return;
    case "moveFile":
    case "moveFolder": {
      const moving = [...entries.values()].filter((entry) => isWithin(entry.path, change.from));
      for (const entry of moving) entries.delete(entry.path);
      for (const entry of moving) {
        const path = movedAlong(entry.path, change.from, change.to);
        entries.set(path, movedTo(entry, path));
      }
      return;
    }
    default:
      unreachable(change);
  }
};

/** `entries` with `changes` applied, oldest first: the list as the server holds it after them. */
export const applyChanges = (
  entries: readonly ListEntry[],
  changes: readonly ChangeEvent[],
): ListEntry[] => {
  const byPath = new Map<string, ListEntry>(entries.map((entry) => [entry.path, entry]));
  for (const change of changes) applyChange(byPath, change);
  return [...byPath.values()];
};
