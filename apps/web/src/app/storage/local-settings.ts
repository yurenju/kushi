/**
 * The viewer's settings kept in localStorage, and what is only of this
 * window, in sessionStorage. Storage can be unavailable (site data blocked,
 * quota full); a setting is then only not remembered across loads, so
 * neither reading nor writing one fails.
 */
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { match, tryCatch } from "@kushi/core/lib/result/index.ts";

/** `device`: localStorage, for every window here. `window`: sessionStorage, for this one, as long as it is open. */
type Where = "device" | "window";

/** Named only once it is used: with site data blocked, naming it throws. */
const storageOf = (where: Where): Storage => (where === "device" ? localStorage : sessionStorage);

/** The storage threw: site data is blocked, or the quota is full. */
class StorageUnavailable {
  readonly _tag = "StorageUnavailable";
  constructor(readonly cause: unknown) {}
}

/** The setting stored under `key`; undefined when there is none or storage is unavailable. */
export const readSetting = (key: string, where: Where = "device"): string | undefined =>
  match(
    tryCatch(
      () => storageOf(where).getItem(key) ?? undefined,
      (cause) => new StorageUnavailable(cause),
    ),
    {
      Ok: ({ value }) => value,
      Err: () => undefined,
    },
  );

/** What was stored is not JSON: not written by Kushi, or by an older version of it. */
class NotJson {
  readonly _tag = "NotJson";
  constructor(readonly cause: unknown) {}
}

/**
 * The setting stored under `key`, parsed as JSON; undefined when there is
 * none, storage is unavailable, or it is not JSON.
 */
export const readJsonSetting = (key: string, where: Where = "device"): unknown =>
  jsonOf(readSetting(key, where));

const jsonOf = (stored: string | undefined): unknown => {
  if (stored === undefined) return undefined;
  return match(
    tryCatch(
      (): unknown => JSON.parse(stored),
      (cause) => new NotJson(cause),
    ),
    {
      Ok: ({ value }) => value,
      Err: () => undefined,
    },
  );
};

/** What the app keeps for one vault is under `kushi-<what>:<the vault's name>`, and a canvas's place under that and its path. */
const OF_A_VAULT = /^kushi-([a-z-]+):(.*)$/s;

/** Whether what is under `key` is of a vault not named in `kept`. */
const isOfAnother = (key: string, kept: readonly string[]): boolean => {
  const [, what, vault] = OF_A_VAULT.exec(key) ?? [];
  if (vault === undefined) return false;
  return !kept.some(
    (name) => name === vault || (what === "canvas-place" && vault.startsWith(`${name}:`)),
  );
};

/** Says when vaults were last forgotten here, and which were not. */
const FORGOTTEN = "kushi-forgotten";

/** Whether what was kept of the vault `vaultName` at `at`, in milliseconds, was forgotten since (`forgetVaults`), in any window. */
export const forgottenSince = (vaultName: string, at: number): boolean => {
  const last = readJsonSetting(FORGOTTEN);
  if (!isRecord(last) || typeof last["at"] !== "number" || last["at"] < at) return false;
  const { kept } = last;
  return !Array.isArray(kept) || !kept.includes(vaultName);
};

/**
 * Removes what is kept for each vault, by its name (its recent notes, open
 * folders, where its notes were left…), but for the vaults named in `kept`.
 * Settings of the whole device stay. A window that still has such a vault
 * open keeps nothing more of it (`writeOfVault`).
 */
export const forgetVaults = (kept: readonly string[]): void => {
  writeSetting(FORGOTTEN, JSON.stringify({ at: Date.now(), kept }));
  for (const where of ["device", "window"] as const) {
    const keys = tryCatch(
      () => Object.keys(storageOf(where)),
      (cause) => new StorageUnavailable(cause),
    );
    if (keys._tag === "Err") continue;
    for (const key of keys.value) {
      if (isOfAnother(key, kept)) writeSetting(key, undefined, where);
    }
  }
};

/** Stores `value` under `key`, or removes the setting when it is undefined. Returns whether it could. */
const stores = (key: string, value: string | undefined, where: Where): boolean => {
  const stored = tryCatch(
    () => {
      const storage = storageOf(where);
      if (value === undefined) storage.removeItem(key);
      else storage.setItem(key, value);
    },
    (cause) => new StorageUnavailable(cause),
  );
  return stored._tag === "Ok";
};

/** Stores `value` under `key`, or removes the setting when it is undefined. */
export const writeSetting = (
  key: string,
  value: string | undefined,
  where: Where = "device",
): void => void stores(key, value, where);

/**
 * Removes from this window what it kept of vaults forgotten since in another
 * one (`forgetVaults`), which cannot reach it: each says when it was kept, `at`.
 */
export const forgetInWindow = (): void => {
  const keys = tryCatch(
    () => Object.keys(sessionStorage),
    (cause) => new StorageUnavailable(cause),
  );
  if (keys._tag === "Err") return;
  for (const key of keys.value) {
    const [, , vault] = OF_A_VAULT.exec(key) ?? [];
    const value = vault === undefined ? undefined : readJsonSetting(key, "window");
    const at = isRecord(value) && typeof value["at"] === "number" ? value["at"] : 0;
    if (vault !== undefined && forgottenSince(vault, at)) writeSetting(key, undefined, "window");
  }
};

/** When each vault was opened here last, by its name, in milliseconds. */
const openedAt = new Map<string, number>();

/** The vault `vaultName` opens here: what is kept of it from now on is not what was forgotten before. */
export const vaultOpened = (vaultName: string): void => void openedAt.set(vaultName, Date.now());

/** Whether the vault `vaultName` was forgotten since it was opened here. */
const isForgotten = (vaultName: string): boolean =>
  forgottenSince(vaultName, openedAt.get(vaultName) ?? 0);

/**
 * `writeSetting` for all that is kept of one vault, by its name. A vault
 * forgotten since it was opened here (`forgetVaults`), the person signed out
 * in this window or in another, is still on screen for a while: nothing of
 * it is written then, or it would be back.
 */
export const writeOfVault = (vaultName: string, key: string, value: string | undefined): void => {
  if (value === undefined || !isForgotten(vaultName)) writeSetting(key, value);
};

/**
 * What is kept under `key` of the vault `vaultName`, read again each time, as
 * another window may have written it. As long as what was written last could
 * not be stored, the quota full say, that is what is read, not the older one
 * still there.
 */
export const keepingFor = (vaultName: string, key: string, where: Where) => {
  let notStored: string | undefined;
  const read = () => notStored ?? readSetting(key, where);
  return {
    read,
    readJson: (): unknown => jsonOf(read()),
    write: (value: string): void => {
      notStored = !isForgotten(vaultName) && stores(key, value, where) ? undefined : value;
    },
  };
};
