// The vaults of a server over HTTP, as a whole: listing them, and deleting
// one and restoring it (ADR 0030). What is in one goes through
// ./http-server-vault.ts.
import { isRecord } from "../lib/record/index.ts";

/** A vault on a server. */
export type VaultSummary = { readonly id: string; readonly name: string };

/** When a vault was deleted, in milliseconds since the epoch, and on which device (裝置), when that is known. */
export type Deletion = { readonly deletedAt: number; readonly by?: string };

/** One of the recently deleted vaults (最近刪除的筆記庫), which can be restored. */
export type DeletedVault = VaultSummary & Deletion;

/** What `GET /api/vaults` answers. */
export type VaultsBody = {
  readonly vaults: readonly VaultSummary[];
  /** For a Kushi app only: the recently deleted ones, the last deleted first. */
  readonly deleted?: readonly DeletedVault[];
  /** For a Kushi app only: the IDs of those deleted for good. What a device keeps of them can go. */
  readonly purged?: readonly string[];
  /**
   * For a Kushi app only: that the trash page (垃圾桶) works with this server,
   * which tells openings, reads a deleted file and restores under another
   * name. Absent from one too old for it.
   */
  readonly trashPage?: boolean;
  /**
   * For a Kushi app only: that this server says who made each version of a
   * file, which the change history (修改紀錄) needs. Absent from one too old for it.
   */
  readonly changeHistory?: boolean;
};

/** What a vault has in it, as is told before it is deleted. */
export type VaultContents = {
  readonly notes: number;
  /** Every other file, but those Kushi and other tools keep for themselves (dot entries). */
  readonly otherFiles: number;
  /** Undefined when the tasks file cannot be read. */
  readonly tasks?: number;
  /** The notes that say they are published (發布). */
  readonly published: number;
};

const vaultIn = (value: unknown): VaultSummary | undefined =>
  isRecord(value) && typeof value["id"] === "string" && typeof value["name"] === "string"
    ? { id: value["id"], name: value["name"] }
    : undefined;

/** A deletion as JSON gives it back; undefined when it is not one. */
export const parseDeletion = (value: unknown): Deletion | undefined => {
  if (!isRecord(value) || typeof value["deletedAt"] !== "number") return undefined;
  const { deletedAt, by } = value;
  return typeof by === "string" ? { deletedAt, by } : { deletedAt };
};

/** One vault as JSON gives it back, as creating or restoring one answers; undefined when it is not one. */
export const parseVault = vaultIn;

/** What a server says of its vaults; undefined when it is not that. */
export const parseVaults = (value: unknown): VaultsBody | undefined => {
  if (!isRecord(value) || !Array.isArray(value["vaults"])) return undefined;
  const vaults = value["vaults"].map(vaultIn);
  if (!vaults.every((vault) => vault !== undefined)) return undefined;
  // One from before vaults could be deleted tells of neither.
  if (!Array.isArray(value["deleted"]) || !Array.isArray(value["purged"])) return { vaults };
  const trashPage = value["trashPage"] === true ? { trashPage: true } : {};
  const changeHistory = value["changeHistory"] === true ? { changeHistory: true } : {};
  const deleted = value["deleted"].flatMap((each: unknown) => {
    const vault = vaultIn(each);
    const deletion = parseDeletion(each);
    return vault === undefined || deletion === undefined ? [] : [{ ...vault, ...deletion }];
  });
  const purged = value["purged"].filter((id: unknown) => typeof id === "string");
  return { vaults, deleted, purged, ...trashPage, ...changeHistory };
};

/** What a vault has in it as JSON gives it back; undefined when it is not that. */
export const parseContents = (value: unknown): VaultContents | undefined => {
  if (!isRecord(value)) return undefined;
  const { notes, otherFiles, tasks, published } = value;
  if (
    typeof notes !== "number" ||
    typeof otherFiles !== "number" ||
    typeof published !== "number"
  ) {
    return undefined;
  }
  return { notes, otherFiles, published, ...(typeof tasks === "number" ? { tasks } : {}) };
};
