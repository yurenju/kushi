// What a Local Copy (本機副本) sent to the server, or received from it, and
// its sync state does not hold (`@kushi/core/sync/sent-changes.ts`), kept in
// the folder's `.kushi/local/sent.json`: each sync reads it anew under the
// lock, so what another tab, or Kushi before it closed, sent is known too.
// The file is only a help: where it cannot be read or written, the syncs go
// on by what this tab has in memory.
import {
  addSent,
  dropExpired,
  type MirrorBase,
  noSentChanges,
  type LocalFolderFailed,
  parseSentChanges,
  type ReadonlySentChanges,
  type SentChanges,
  sentChangesText,
} from "@kushi/core/sync/index.ts";
import { type AsyncResult, ok } from "@kushi/core/lib/result/index.ts";
import { readSent, writeSent } from "./local-copy-folder.ts";

export type KeptSent = {
  /** What was sent, for a sync to go by and bring up to date in place. */
  readonly changes: SentChanges;
  /**
   * Brings `changes` in line with the folder, as a sync begins that goes on
   * from `base`: what was sent from another base is dropped, there too.
   */
  readonly load: (base: MirrorBase) => Promise<void>;
  /**
   * Has the folder keep `sent`, `changes` by default; no file is left for
   * none. Where it fails, `changes` still has it for this tab: the caller
   * may ignore that, and does.
   */
  readonly keep: (sent?: ReadonlySentChanges) => AsyncResult<void, LocalFolderFailed>;
};

/** What the Local Copy in `folder` keeps of what it sent. Used under the sync's lock only. */
export const keptSent = (folder: FileSystemDirectoryHandle): KeptSent => {
  const changes = noSentChanges();
  /** The file's text as last read or written; undefined when there is none. */
  let inFolder: string | undefined;
  /** Whether the file could not be brought in line with `changes`, which then knows better. */
  let unwritten = false;

  const keep: KeptSent["keep"] = async (sent = changes) => {
    const text = sent.size === 0 ? undefined : sentChangesText(sent);
    if (text !== inFolder) {
      const written = await writeSent(folder, text);
      unwritten = written._tag === "Err";
      if (written._tag === "Err") return written;
      inFolder = text;
    }
    unwritten = false;
    return ok(undefined);
  };

  const load: KeptSent["load"] = async (base) => {
    const read = await readSent(folder);
    if (read._tag === "Ok") {
      const there = read.value === undefined ? noSentChanges() : parseSentChanges(read.value);
      // The very text this tab could not replace is older than what it knows.
      const known = unwritten && read.value === inFolder;
      if (there !== undefined && !known) {
        if (!unwritten) changes.clear();
        dropExpired(changes, base);
        dropExpired(there, base);
        addSent(changes, there);
      }
      inFolder = read.value;
    }
    dropExpired(changes, base);
    // Left there, one from another base would count again were the file ever back at that.
    // That it cannot be written is ignored, as `keep` says.
    if (read._tag === "Ok") await keep();
  };

  return { changes, load, keep };
};
