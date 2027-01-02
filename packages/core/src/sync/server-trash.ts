// The trash (垃圾桶) of a vault's server as its page uses it: through the
// vault open on this device, so that what waits here is sent first, and what
// is put back is here too.
import type { AsyncResult } from "../lib/result/index.ts";
import type { AlreadyExists, FileNotFound } from "../core/vault/index.ts";
import type {
  NotInTrash,
  RequestError,
  TrashedFile,
  Untrashed,
  VersionContent,
} from "./protocol.ts";

export type ServerTrash = {
  /**
   * The deleted files, the last deleted first, those this device had still
   * to tell the server of among them. Asks the server whether or not it was
   * last reached.
   */
  readonly list: () => AsyncResult<readonly TrashedFile[], RequestError>;
  /** What is in the file `id`. */
  readonly read: (id: string) => AsyncResult<VersionContent, NotInTrash | RequestError>;
  /** Puts the file `id` back where it was, or beside what has its name now (`rename` of `ServerVault.restoreTrashed`). */
  readonly restore: (
    id: string,
  ) => AsyncResult<Untrashed, NotInTrash | AlreadyExists | FileNotFound | RequestError>;
  /** Resolves once this device has what was put back, as far as it can. */
  readonly settle: () => Promise<void>;
};
