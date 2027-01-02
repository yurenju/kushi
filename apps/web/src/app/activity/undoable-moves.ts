// Which renames and moves of the activity log (活動紀錄) can be undone (復原).
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { ActivityEntry, ActivityEvent } from "@kushi/core/sync/protocol.ts";
import { after, isKushis } from "./after-event.ts";

type Entry = Pick<ActivityEntry, "id" | "event">;
type MoveEvent = Extract<ActivityEvent, { readonly type: "moveFile" | "moveFolder" }>;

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
