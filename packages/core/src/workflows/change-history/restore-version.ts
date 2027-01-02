// Restoring a note to one of its versions (還原), and undoing that: both make
// a version its content again, if it still holds what the person saw.
import type { NotePath } from "../../core/vault/index.ts";
import type { ContentHash } from "../../sync/protocol.ts";
import type { ServerHistory } from "../../sync/server-history.ts";
import { type HistoryTrouble, troubleOf } from "./change-history.ts";

export type Restoring =
  /** `hash`: of what the note holds now. */
  | { readonly _tag: "Restored"; readonly hash: ContentHash }
  /** It held something else by then, and was left as it is. */
  | { readonly _tag: "Changed" }
  | { readonly _tag: "NotRestored"; readonly trouble: RestoreTrouble };

/** Why it was not: as for reading, or something written here is not on the server yet, and would not be kept. */
export type RestoreTrouble = HistoryTrouble | "unsent";

/**
 * Makes the version `id` the content of the note at `path`, if that is still
 * the one whose hash is `now`, and waits until this device has it. What it
 * held stays as a version, which restores it in turn.
 */
export const restoreVersion = async (
  server: ServerHistory,
  path: NotePath,
  id: string,
  now: ContentHash,
): Promise<Restoring> => {
  const written = await server.restore(path, id, now);
  if (written._tag === "Ok") {
    await server.settle();
    return { _tag: "Restored", hash: written.value.hash };
  }
  const { error } = written;
  if (error._tag === "VersionConflict") return { _tag: "Changed" };
  return {
    _tag: "NotRestored",
    trouble: error._tag === "NotSent" ? "unsent" : troubleOf(error),
  };
};
