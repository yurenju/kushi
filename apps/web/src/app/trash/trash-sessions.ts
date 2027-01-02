/** The trash page (垃圾桶) of the vault open: one list for every pane that shows it. */
import { useSyncExternalStore } from "react";
import type { ServerTrash } from "@kushi/core/sync/server-trash.ts";
import {
  createTrashSession,
  type TrashSession,
  type TrashState,
} from "@kushi/core/workflows/trash/trash-session.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { useVault } from "../vault/vault-context.ts";

/** Kept by the trash of the vault open, and let go of with it. */
const sessions = new WeakMap<ServerTrash, TrashSession>();

/** The trash of the vault open; undefined where it has none the app can show, as on this computer alone. */
export const useTrashSession = (): TrashSession | undefined => {
  const trash = remoteOf(useVault())?.trash;
  if (trash === undefined) return undefined;
  const session = sessions.get(trash) ?? createTrashSession(trash);
  sessions.set(trash, session);
  return session;
};

const noSubscription = () => () => undefined;
const nothing = () => undefined;

/** The trash as last read; renders again as it changes. */
export const useTrashState = (): TrashState | undefined => {
  const session = useTrashSession();
  return useSyncExternalStore(session?.subscribe ?? noSubscription, session?.state ?? nothing);
};
