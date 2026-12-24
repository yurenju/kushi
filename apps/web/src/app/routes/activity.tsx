import { createFileRoute, Navigate } from "@tanstack/react-router";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { ActivityLog } from "../activity/activity-log.tsx";
import { useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";

/**
 * The activity log (活動紀錄) of the vault open, in the main area. A vault
 * on this computer has none: the address goes back to `/`.
 */
const Activity = () => {
  const vault = useVault();
  const { clock } = Route.useRouteContext();
  const remote = useRemoteStatus(vault);
  const read = remoteOf(vault)?.activity;
  if (read === undefined) return <Navigate to="/" replace />;
  return (
    <ActivityLog vaultName={vault.name} read={read} lastSynced={remote?.lastSynced} clock={clock} />
  );
};

export const Route = createFileRoute("/activity")({ component: Activity });
