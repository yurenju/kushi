// The account's vaults as a whole over the API: the list, and deleting and
// restoring one (ADR 0030). Only a Kushi app deletes and restores, or hears
// of the deleted ones (最近刪除的筆記庫): for an integration key or an MCP
// client a deleted vault is as one that never was.
import { insufficientScope } from "@cloudflare/workers-oauth-provider";
import { fromPromise, match } from "@kushi/core/lib/result/index.ts";
import type { Deletion, VaultsBody } from "@kushi/core/sync/server-vaults.ts";
import {
  abilitiesOf,
  type AppGrant,
  type Credential,
  inReach,
  isKushiApp,
  reachableVaults,
} from "../access/access.ts";
import { accounts } from "../auth/session.ts";
import { logAllowed } from "../diagnostics/request-log.ts";
import type { Env } from "../env.ts";
import { deviceName, grantsOf } from "../oauth/grants.ts";
import { reply } from "../reply.ts";
import { refuse } from "./answers.ts";

/** What `GET /api/vaults` answers `credential`. */
export const vaultsBody = async (env: Env, credential: Credential): Promise<VaultsBody> => {
  const vaults = await reachableVaults(env, credential);
  if (!isKushiApp(credential)) return { vaults };
  const store = accounts(env);
  const [deleted, purged] = await Promise.all([
    store.deletedVaults(credential.accountId),
    store.purgedVaults(credential.accountId),
  ]);
  return {
    vaults,
    deleted: deleted.filter(({ id }) => inReach(credential.reach, id)),
    purged: purged.filter((id) => inReach(credential.reach, id)),
    trashPage: true,
    changeHistory: true,
  };
};

/** That the vault `id` is deleted and can be restored, when `credential` may hear of it. */
export const deletedVault = async (
  env: Env,
  credential: Credential,
  id: string,
): Promise<Deletion | undefined> => {
  if (!isKushiApp(credential) || !inReach(credential.reach, id)) return undefined;
  const deleted = await accounts(env).deletedVaults(credential.accountId);
  const found = deleted.find((vault) => vault.id === id);
  return (
    found && {
      deletedAt: found.deletedAt,
      ...(found.by === undefined ? {} : { by: found.by }),
    }
  );
};

/** The grant that may delete and restore the vault `id`, or why `credential` may not. */
const changing = (credential: Credential, id: string): AppGrant | Response => {
  if (!isKushiApp(credential) || !inReach(credential.reach, id)) {
    return refuse(403, { error: "forbidden" });
  }
  return abilitiesOf(credential).includes("write")
    ? credential
    : refuse(
        403,
        { error: "forbidden", missing: "write" },
        insufficientScope(credential.auth, ["read", "write"]).headers,
      );
};

type Change = (request: Request, env: Env, credential: Credential, id: string) => Promise<Response>;

const vaultObject = (env: Env, id: string) => env.VAULT.get(env.VAULT.idFromName(id));

/** DELETE of a vault: it is gone for every device and client, and can be restored for 30 days. */
export const deleteVault: Change = async (request, env, credential, id) => {
  if (request.method !== "DELETE") {
    return reply(405, { error: "method_not_allowed" }, { Allow: "DELETE" });
  }
  const grantOrRefusal = changing(credential, id);
  if (grantOrRefusal instanceof Response) return grantOrRefusal;
  const { accountId, grantId } = grantOrRefusal;
  const grants = await grantsOf(new URL(request.url).origin, env, accountId);
  const grant = grants.find((each) => each.id === grantId);
  const by = grant === undefined ? undefined : deviceName(grant);
  if (!(await accounts(env).deleteVault(accountId, id, by))) {
    const deleted = await deletedVault(env, credential, id);
    return refuse(403, { error: "forbidden", ...(deleted === undefined ? {} : { deleted }) });
  }
  logAllowed(request, { vault: id });
  // It is deleted whether or not this works: a connection left open only has nothing more to say.
  await fromPromise(
    () => vaultObject(env, id).endConnections(),
    () => undefined,
  );
  return new Response(null, { status: 204 });
};

/** POST: restores a deleted vault, as it was. */
export const restoreVault: Change = async (request, env, credential, id) => {
  if (request.method !== "POST") {
    return reply(405, { error: "method_not_allowed" }, { Allow: "POST" });
  }
  const grantOrRefusal = changing(credential, id);
  if (grantOrRefusal instanceof Response) return grantOrRefusal;
  const deleted = await deletedVault(env, credential, id);
  if (deleted === undefined) return refuse(404, { error: "not_found" });
  logAllowed(request, { vault: id });
  // First the vault hears of it, so that nothing in it is forgotten for the days it was away.
  await vaultObject(env, id).restoring(deleted.deletedAt);
  return match(await accounts(env).restoreVault(credential.accountId, id), {
    Restored: ({ vault }) => reply(200, vault),
    NotDeleted: () => refuse(404, { error: "not_found" }),
  });
};
