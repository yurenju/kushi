// The activity log (活動紀錄) as the API gives it: the vault's change log
// with who made each change named as the account calls it now (ADR 0016),
// and a file's versions with who made each, named the same.
import type { ActivityActor, ActivityEntry, ActivityPage } from "@kushi/core/sync/protocol.ts";
import { keyOfActor, type NamedVersion, namedVersions } from "../access/access.ts";
import { accounts } from "../auth/session.ts";
import type { Env } from "../env.ts";
import { deviceName, grantsOf } from "../oauth/grants.ts";
import type { LoggedActivity, SavedVersion } from "../vault/vault-object.ts";

/**
 * Who each of `actors` (as `actorOf` gives them) is to the account
 * `accountId`: a grant as its device, a key by its name; one that is gone,
 * unnamed. Each has its `id`, for Kushi's app to tell two of one name apart.
 */
const whoOf = async (
  env: Env,
  origin: string,
  accountId: string,
  actors: readonly string[],
): Promise<(actor: string) => ActivityActor> => {
  const asked = new Set(actors);
  const keyIds = [...asked].flatMap((actor) => keyOfActor(actor) ?? []);
  const grantIds = [...asked].filter((actor) => keyOfActor(actor) === undefined);
  const keyNames: Record<string, string> =
    keyIds.length === 0 ? {} : await accounts(env).keyNames(accountId, keyIds);
  const devices = new Map(
    grantIds.length === 0
      ? []
      : (await grantsOf(origin, env, accountId)).map((grant) => [grant.id, deviceName(grant)]),
  );
  return (actor) => {
    const key = keyOfActor(actor);
    const name = key === undefined ? devices.get(actor) : keyNames[key];
    const kind = key === undefined ? "device" : "integrationKey";
    return { kind, id: actor, ...(name === undefined ? {} : { name }) };
  };
};

/** The page of `logged` entries of a vault of `accountId`, each actor named. Only `forApp` are their IDs told. */
export const namedActivity = async (
  env: Env,
  origin: string,
  accountId: string,
  logged: {
    readonly entries: readonly LoggedActivity[];
    readonly more: boolean;
    readonly problems: number;
  },
  forApp: boolean,
): Promise<ActivityPage> => {
  const who = await whoOf(
    env,
    origin,
    accountId,
    logged.entries.map((entry) => entry.actor),
  );
  const named = (actor: string): ActivityActor => {
    const { id, ...rest } = who(actor);
    return forApp && id !== undefined ? { ...rest, id } : rest;
  };
  const entries = logged.entries.map(({ actor, ...entry }): ActivityEntry => ({
    ...entry,
    actor: named(actor),
  }));
  const last = entries.at(-1);
  const { problems } = logged;
  return logged.more && last !== undefined
    ? { entries, next: last.id, problems }
    : { entries, problems };
};

/** The versions of a file in a vault of `accountId` as `namedVersions` has them, each with who made it, where that is known. */
export const attributedVersions = async (
  env: Env,
  origin: string,
  accountId: string,
  versions: readonly SavedVersion[],
): Promise<NamedVersion[]> => {
  const makers = versions.map((version) => version.device).filter(Boolean);
  const [named, who] = await Promise.all([
    namedVersions(env, accountId, versions),
    whoOf(env, origin, accountId, makers),
  ]);
  return named.map((version, at) => {
    const maker = versions[at]?.device ?? "";
    return maker === "" ? version : { ...version, actor: who(maker) };
  });
};
