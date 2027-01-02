import { Navigate, useRouteContext } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { TrashSession } from "@kushi/core/workflows/trash/trash-session.ts";
import { usePaneItem } from "../panes/panes.tsx";
import { trashedShownIn } from "../panes/trash-item.ts";
import { useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { TrashList } from "./trash-list.tsx";
import { useTrashSession } from "./trash-sessions.ts";
import { TrashedFileView } from "./trashed-file-view.tsx";
import "../styles/trash.css";

/** Has the trash read as its page opens, and again once the server is reached again or a file is deleted here. */
const useFollowing = (session: TrashSession, online: boolean) => {
  const listing = useVaultListing();
  useEffect(() => void session.open(), [session]);
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) void session.refresh();
    wasOnline.current = online;
  }, [session, online]);
  useEffect(() => {
    const countNow = () => listing.files()?.targets.length ?? 0;
    let count = countNow();
    return listing.subscribe(() => {
      const now = countNow();
      if (now < count) void session.refresh();
      count = now;
    });
  }, [session, listing]);
};

const Trash = (props: { readonly session: TrashSession }) => {
  const { session } = props;
  const vault = useVault();
  const { clock } = useRouteContext({ from: "__root__" });
  const online = useRemoteStatus(vault)?.online !== false;
  useFollowing(session, online);
  const id = trashedShownIn(usePaneItem());
  return id === undefined ? (
    <TrashList session={session} online={online} vaultName={vault.name} clock={clock} />
  ) : (
    <TrashedFileView key={id} id={id} session={session} online={online} clock={clock} />
  );
};

/**
 * The trash (垃圾桶) of the vault open, in a pane: its list, or one deleted
 * file to look at. A vault on this computer has none, nor does a server from
 * before it could be looked into: the address goes back to `/`.
 */
export const TrashPage = () => {
  const session = useTrashSession();
  const remote = useRemoteStatus(useVault());
  if (session === undefined || remote?.hasTrashPage === false) return <Navigate to="/" replace />;
  return <Trash session={session} />;
};
