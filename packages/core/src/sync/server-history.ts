// The versions of a note (歷史版本) a vault's server keeps, as the change
// history (修改紀錄) uses them: through the vault open on this device, so
// that what waits here is sent first, and what is restored is here too.
import { err, type AsyncResult } from "../lib/result/index.ts";
import type { FileNotFound, NotePath } from "../core/vault/index.ts";
import {
  type ContentHash,
  type HistoryVersion,
  type RequestError,
  type ServerVault,
  VersionConflict,
  type VersionContent,
  type Written,
} from "./protocol.ts";

/** What this device has of the file is not all on the server yet: a version restored would not replace that, nor keep it. */
export class NotSent {
  readonly _tag = "NotSent";
  constructor(readonly path: NotePath) {}
}

export type ServerHistory = {
  /**
   * The versions of the file at `path`, newest first: the newest is what is
   * there now, what this device had still to send included. Asks the server
   * whether or not it was last reached.
   */
  readonly list: (
    path: NotePath,
  ) => AsyncResult<readonly HistoryVersion[], FileNotFound | RequestError>;
  /** What was in the version `id` of the file at `path`. */
  readonly read: (
    path: NotePath,
    id: string,
  ) => AsyncResult<VersionContent, FileNotFound | RequestError>;
  /**
   * Makes the version `id` the content of the file at `path`, as a version of
   * its own. VersionConflict where the file holds anything but the content
   * whose hash is `now` by then, having sent what waits here; NotSent where
   * that could not all be sent.
   */
  readonly restore: (
    path: NotePath,
    id: string,
    now: ContentHash,
  ) => AsyncResult<Written, NotSent | VersionConflict | FileNotFound | RequestError>;
  /** Resolves once this device has what was restored, as far as it can. */
  readonly settle: () => Promise<void>;
};

/** `ServerHistory.restore` on `server`, which has all this device had to send. */
export const restoreOver = async (
  server: Pick<ServerVault, "read" | "restoreVersion">,
  path: NotePath,
  id: string,
  now: ContentHash,
): ReturnType<ServerHistory["restore"]> => {
  const current = await server.read(path);
  if (current._tag === "Err") return current;
  const { version, hash } = current.value;
  // The version is asked for too, so nothing written since is replaced either.
  return hash === now
    ? server.restoreVersion(path, id, version)
    : err(new VersionConflict(path, version));
};
