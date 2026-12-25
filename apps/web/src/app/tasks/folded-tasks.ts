import { useEffect, useState } from "react";
import { readJsonSetting, writeSetting } from "../storage/local-settings.ts";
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

/** The tasks folded in the open vault, none until one is, remembered on this device. */
export const useFoldedTasks = (): FoldedTasks => {
  const { name } = useVault();
  const [folded, setFolded] = useState(() => load(name));
  useEffect(() => {
    writeSetting(storageKey(name), folded.size === 0 ? undefined : JSON.stringify([...folded]));
  }, [name, folded]);
  return {
    has: (taskId) => folded.has(taskId),
    toggle: (taskId) => {
      const next = new Set(folded);
      if (!next.delete(taskId)) next.add(taskId);
      setFolded(next);
    },
    unfold: (taskIds) => {
      if (!taskIds.some((id) => folded.has(id))) return;
      setFolded(new Set([...folded].filter((id) => !taskIds.includes(id))));
    },
  };
};
