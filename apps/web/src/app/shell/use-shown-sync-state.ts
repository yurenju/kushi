import { useEffect, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { RemoteView } from "../vault/remote-status.ts";
import { type ImportProgress, isChanging, type SyncState, syncStateOf } from "./sync-state.ts";

/** How long changes are on their way before the top bar says 同步中. */
export const CHANGING_SHOWN_AFTER_MS = 2000;

/** How long the two sides are only compared before it does: what is on screen may be old by then. */
export const CHECKING_SHOWN_AFTER_MS = 10_000;

/** Whether `on` has held for `ms` without a break. */
const useLasting = (on: boolean, ms: number, clock: Clock): boolean => {
  const [lasted, setLasted] = useState(false);
  if (lasted && !on) setLasted(false);
  useEffect(() => (on ? clock.after(ms, () => setLasted(true)) : undefined), [on, ms, clock]);
  return on && lasted;
};

/** Whether changes have been on their way ever since the vault was offline. */
const useChangingSinceOffline = (offline: boolean, changing: boolean): boolean => {
  const [since, setSince] = useState(offline);
  const now = offline || (since && changing);
  if (now !== since) setSince(now);
  return now && !offline;
};

/**
 * The state the top bar shows of `remote`, `importing` into it or not
 * (SyncStatus in docs/design-system.md): as `syncStateOf` has it, but
 * Synced until a sync has gone on for long enough to be worth a look. One
 * that sends what waited offline is shown at once, in place of 離線.
 * Undefined for a vault on this computer with no import running.
 */
export const useShownSyncState = (
  remote: RemoteView | undefined,
  importing: ImportProgress | undefined,
  clock: Clock,
): SyncState | undefined => {
  const online = remote?.online === true;
  const changing = online && isChanging(remote);
  const changingLong = useLasting(changing, CHANGING_SHOWN_AFTER_MS, clock);
  const busyLong = useLasting(
    changing || (online && remote.syncing),
    CHECKING_SHOWN_AFTER_MS,
    clock,
  );
  const sinceOffline = useChangingSinceOffline(remote?.online === false, changing);
  if (remote === undefined) {
    return importing === undefined ? undefined : { _tag: "Importing", ...importing };
  }
  const state = syncStateOf(remote, importing);
  return state._tag === "Syncing" && !changingLong && !busyLong && !sinceOffline
    ? { _tag: "Synced" }
    : state;
};
