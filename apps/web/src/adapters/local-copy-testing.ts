// What the tests of a Local Copy (本機副本) wait on. They run over real files,
// which take as long as the machine is busy, so they wait for what the Local
// Copy tells, never for a time they guess: a wait that never ends is the
// test's own timeout to stop.
import type { RemoteVault } from "./remote-vault.ts";

/** Resolves once `holds` does, asked again each time `vault` tells of a change in its sync status. */
export const until = ({ remote }: RemoteVault, holds: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const check = () => {
      if (!holds()) return;
      stop();
      resolve();
    };
    const stop = remote.subscribe(check);
    check();
  });

/** Resolves once `vault` has synced and no sync is running. */
export const synced = (vault: RemoteVault): Promise<void> =>
  until(vault, () => vault.remote.lastSynced() !== undefined && !vault.remote.syncing());
