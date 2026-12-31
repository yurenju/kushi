import type { Vault } from "../core/vault/index.ts";
import { onReachedAgain } from "../sync/remote-sync.ts";

/** A check run on coming back; it handles its own failures and never rejects. */
export type ComingBackCheck = () => Promise<void>;

/** The checks run when the person comes back to Kushi, of what is open. */
export type NoteChecks = {
  /** Adds a check of an open note. Returns a function that removes it. */
  readonly checkNote: (check: ComingBackCheck) => () => void;
};

/** Has what is open read again, by who wrote its file. */
export type ReadsAfresh = {
  /**
   * Runs every check once, of all that is there now: after a run in progress, which may have read a file before
   * what was just written there.
   */
  readonly runAfresh: () => Promise<void>;
};

/**
 * Calls `read` when what was read of the vault may have changed: the person
 * came back, the vault told of a change made elsewhere, or its server can be
 * reached again. Returns a function that stops it.
 */
export const onReadAgain = (
  vault: Vault,
  comingBack: NoteChecks,
  read: () => Promise<void>,
): (() => void) => {
  const forget = comingBack.checkNote(read);
  const unsubscribe = onReachedAgain(vault, () => void read());
  return () => {
    forget();
    unsubscribe();
  };
};
