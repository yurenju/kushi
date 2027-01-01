// Which renames and moves of the activity log (活動紀錄) can be undone (復原).
import { isWithin, movedAlong, type NotePath } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import type { ActivityEntry, ActivityEvent } from "@kushi/core/sync/protocol.ts";

type Entry = Pick<ActivityEntry, "id" | "event">;
type MoveEvent = Extract<ActivityEvent, { readonly type: "moveFile" | "moveFolder" }>;

/** Where what is at `path` is after `event`; undefined when it is gone, or something else took its place. */
const after = (path: NotePath, event: ActivityEvent): NotePath | undefined => {
  switch (event.type) {
    case "moveFile":
    case "moveFolder":
      if (isWithin(path, event.from)) return movedAlong(path, event.from, event.to);
      return path === event.to ? undefined : path;
    case "delete":
      return isWithin(path, event.path) ? undefined : path;
    case "create":
    case "conflictCopy":
      return path === event.path ? undefined : path;
    case "write":
    case "unsynced":
    case "resolved":
    case "imported":
      return path;
    default:
      return unreachable(event);
  }
};

/** Kushi's own files move only by what it does itself. */
const isKushis = (path: NotePath): boolean => path.startsWith(".kushi/");

/**
 * The IDs of those of `entries`, the log from its newest entry on, whose
 * move can be undone as it was meant: the very file or folder it moved is
 * where it put it, by what the entries after it say. Renamed twice, only
 * the last can, until that is undone. Not in `.kushi/`, nor one that made a
 * note the main note of a task (`isMainNote`), which would lose it.
 */
export const undoableMoves = (
  entries: readonly Entry[],
  isMainNote: (path: NotePath) => boolean,
): ReadonlySet<string> => {
  let followed: readonly { id: string; move: MoveEvent; at: NotePath }[] = [];
  for (const { id, event } of entries.toReversed()) {
    followed = followed.flatMap((each) => {
      const at = after(each.at, event);
      return at === undefined ? [] : [{ ...each, at }];
    });
    if (event.type === "moveFile" || event.type === "moveFolder") {
      followed = [...followed, { id, move: event, at: event.to }];
    }
  }
  return new Set(
    followed.flatMap(({ id, move: { type, from, to }, at }) =>
      at !== to || isKushis(from) || isKushis(to) || (type === "moveFile" && isMainNote(to))
        ? []
        : [id],
    ),
  );
};
