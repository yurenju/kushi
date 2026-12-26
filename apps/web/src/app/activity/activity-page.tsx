import { Navigate, useRouteContext } from "@tanstack/react-router";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";
import { ActivityLog } from "./activity-log.tsx";

/**
 * The activity log (活動紀錄) of the vault open, in a pane. A vault
 * on this computer has none: the address goes back to `/`.
 */
export const ActivityPage = () => {
  const vault = useVault();
  const { clock } = useRouteContext({ from: "__root__" });
  const remote = useRemoteStatus(vault);
  const read = remoteOf(vault)?.activity;
  if (read === undefined) return <Navigate to="/" replace />;
  return (
    <ActivityLog vaultName={vault.name} read={read} lastSynced={remote?.lastSynced} clock={clock} />
  );
};
