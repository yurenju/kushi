import { createContext, useContext, useEffect } from "react";
import { panic } from "@kushi/core/lib/result/index.ts";

/** A check run on coming back; it handles its own failures and never rejects. */
export type ComingBackCheck = () => Promise<void>;

/**
 * Brings what Kushi shows up to date with the vault when the person comes
 * back to Kushi (the window gets focus, the tab shows again): the file tree
 * first, then the open notes, so a note found gone is off the tree by the
 * time a notice says so. Nothing watches the vault in between.
 */
export type ComingBack = {
  /**
   * Runs every check once, the tree's before the notes'. While a run is not
   * done, another is skipped rather than queued.
   */
  readonly run: () => Promise<void>;
  /**
   * `run`, of all that is there now: after the one in progress, which may have read a file before
   * what was just written there.
   */
  readonly runAfresh: () => Promise<void>;
  /** Adds a check of the file tree. Returns a function that removes it. */
  readonly checkTree: (check: ComingBackCheck) => () => void;
  /** Adds a check of an open note. Returns a function that removes it. */
  readonly checkNote: (check: ComingBackCheck) => () => void;
};

export const createComingBack = (): ComingBack => {
  const treeChecks = new Set<ComingBackCheck>();
  const noteChecks = new Set<ComingBackCheck>();
  let running: Promise<void> | undefined;
  const add = (checks: Set<ComingBackCheck>) => (check: ComingBackCheck) => {
    checks.add(check);
    return () => checks.delete(check);
  };
  const run = async () => {
    if (running !== undefined) return undefined;
    const checkAll = async () => {
      await Promise.all([...treeChecks].map((check) => check()));
      await Promise.all([...noteChecks].map((check) => check()));
    };
    // A defect in a check still surfaces, but never stops later comings back.
    running = checkAll().finally(() => {
      running = undefined;
    });
    return running;
  };
  return {
    run,
    runAfresh: async () => {
      // Its defects are for whoever ran it.
      await Promise.allSettled([running]);
      // One begun since then has what is there now, too.
      return running ?? run();
    },
    checkTree: add(treeChecks),
    checkNote: add(noteChecks),
  };
};

/** The root route provides it along with the open vault. */
export const ComingBackContext = createContext<ComingBack | undefined>(undefined);

export const useComingBack = (): ComingBack =>
  useContext(ComingBackContext) ?? panic("useComingBack outside an open vault");

/** What is read from a file of Kushi's own: the tasks, the vault's settings. */
type KeptFile = {
  readonly getSnapshot: () => { readonly off: { readonly _tag: string } | undefined };
  readonly read: () => Promise<void>;
};

/**
 * Brings what `kept` read up to date when the person comes back to Kushi or
 * the vault tells of a change made elsewhere, once it has been read at all.
 */
export const useReadOnComingBack = (
  kept: KeptFile | undefined,
  comingBack: ComingBack | undefined,
): void => {
  useEffect(() => {
    if (kept === undefined || comingBack === undefined) return undefined;
    return comingBack.checkNote(async () => {
      if (kept.getSnapshot().off?._tag !== "NotRead") await kept.read();
    });
  }, [kept, comingBack]);
};
