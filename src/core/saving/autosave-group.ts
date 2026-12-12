import type { Autosave } from "./autosave.ts";

/**
 * The autosaves of every note open in one vault, so the moments that touch
 * them all (the page hidden, leaving the page, switching vaults) can flush
 * or check them together.
 */
export type AutosaveGroup = {
  /** Adds a note's autosave. Returns a function that takes it out again. */
  readonly track: (autosave: Autosave) => () => void;
  /** Writes every change not yet written, in every note; resolves once all are written. */
  readonly flush: () => Promise<void>;
  /** Whether any note has a change not yet written. */
  readonly pending: () => boolean;
};

export const createAutosaveGroup = (): AutosaveGroup => {
  const autosaves = new Set<Autosave>();
  return {
    track: (autosave) => {
      autosaves.add(autosave);
      return () => autosaves.delete(autosave);
    },
    flush: async () => {
      await Promise.all([...autosaves].map((autosave) => autosave.flush()));
    },
    pending: () => [...autosaves].some((autosave) => autosave.pending()),
  };
};
