import { createContext, useContext } from "react";
import type { AutosaveGroup, Clock } from "../../core/saving/index.ts";
import { panic } from "../../lib/result/index.ts";

/** How notes in the open vault are saved: the vault's autosaves, and the clock they wait on. */
export type Saving = {
  readonly autosaves: AutosaveGroup;
  readonly clock: Clock;
};

/** The root route provides it along with the open vault. */
export const SavingContext = createContext<Saving | undefined>(undefined);

export const useSaving = (): Saving =>
  useContext(SavingContext) ?? panic("useSaving outside an open vault");
