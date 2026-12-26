import { useState } from "react";
import { readJsonSetting, writeOfVault } from "../storage/local-settings.ts";
import { useVault } from "../vault/vault-context.ts";

/** The tasks whose subtasks (子任務) are not shown under them, and what shows and hides them. */
export type FoldedTasks = {
  readonly has: (taskId: string) => boolean;
  readonly toggle: (taskId: string) => void;
  /** Shows them again under each of these. */
  readonly unfold: (taskIds: readonly string[]) => void;
};

const storageKey = (vaultName: string) => `kushi-folded-tasks:${vaultName}`;

const load = (vaultName: string): ReadonlySet<string> => {
  const stored = readJsonSetting(storageKey(vaultName));
  return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : []);
};

/**
 * Changes what is remembered, as it is by now: several places (窗格) may have
 * folded tasks since this one read it.
 */
const remember = (vaultName: string, change: (folded: Set<string>) => void) => {
  const folded = new Set(load(vaultName));
  change(folded);
  writeOfVault(
    vaultName,
    storageKey(vaultName),
    folded.size === 0 ? undefined : JSON.stringify([...folded]),
  );
};

/**
 * The tasks folded in the open vault, none until one is, remembered on this
 * device. Each place has its own on screen, begun with what is remembered.
 */
export const useFoldedTasks = (): FoldedTasks => {
  const { name } = useVault();
  const [folded, setFolded] = useState(() => load(name));
  return {
    has: (taskId) => folded.has(taskId),
    toggle: (taskId) => {
      const next = new Set(folded);
      if (!next.delete(taskId)) next.add(taskId);
      setFolded(next);
      const isFolded = next.has(taskId);
      remember(name, (all) => {
        if (isFolded) all.add(taskId);
        else all.delete(taskId);
      });
    },
    unfold: (taskIds) => {
      if (!taskIds.some((id) => folded.has(id))) return;
      setFolded(new Set([...folded].filter((id) => !taskIds.includes(id))));
      remember(name, (all) => {
        for (const id of taskIds) all.delete(id);
      });
    },
  };
};
