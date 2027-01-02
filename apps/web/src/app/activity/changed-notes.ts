// Which entries of the activity log (活動紀錄) lead to the change history (修改紀錄) of a note.
import { isNote, type NotePath } from "@kushi/core/core/vault/index.ts";
import type { ActivityEntry } from "@kushi/core/sync/protocol.ts";
import type { Saved } from "@kushi/core/workflows/change-history/writing-sessions.ts";
import { after, isKushis } from "./after-event.ts";

/** A note as an entry changed it: where it is now, and whose save it was. */
export type ChangedNote = { readonly path: NotePath; readonly saved: Saved };

/**
 * The notes changed by `entries`, the log from its newest entry on, by the
 * entry's ID: each followed to where it is now by what the entries after it
 * say. Left out where the note is deleted or another has its path, where
 * only the links in it were changed for a rename, and where the server does
 * not say who it was.
 */
export const changedNotes = (
  entries: readonly Pick<ActivityEntry, "id" | "at" | "actor" | "event">[],
): ReadonlyMap<string, ChangedNote> => {
  let followed: readonly (ChangedNote & { readonly id: string })[] = [];
  for (const { id, at, actor, event } of entries.toReversed()) {
    followed = followed.flatMap((each) => {
      const path = after(each.path, event);
      return path === undefined ? [] : [{ ...each, path }];
    });
    if (event.type === "write" && event.reason === "edit" && actor.id !== undefined) {
      followed = [...followed, { id, path: event.path, saved: { by: actor.id, at } }];
    }
  }
  return new Map(
    followed.flatMap(({ id, path, saved }) =>
      isNote(path) && !isKushis(path) ? [[id, { path, saved }] as const] : [],
    ),
  );
};
