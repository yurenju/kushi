import { useMemo, useSyncExternalStore } from "react";
import { dailyNoteOn, newDailyNote } from "@kushi/core/core/daily-notes/index.ts";
import type { VaultFiles } from "@kushi/core/core/links/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import {
  type SettingsOff,
  type SettingsShown,
  useSettingsShown,
} from "../settings/vault-settings.ts";
import { useVaultListing } from "./vault-listing.ts";

/** Where the daily note (每日筆記) of a day is, or would be made. */
export type DailyNotePlace =
  /** The settings are not read yet, or the vault is not listed: what it was last known to hold tells only of a note there. */
  | { readonly _tag: "NotKnown" }
  /** The settings cannot be read. */
  | { readonly _tag: "SettingsOff"; readonly off: SettingsOff }
  /** No folder is set, or the vault has none at `missing`, the one that is. */
  | { readonly _tag: "NoFolder"; readonly missing: NotePath | undefined }
  | { readonly _tag: "There"; readonly path: NotePath }
  | { readonly _tag: "NotMade"; readonly path: NotePath };

/** Where the daily note of `day` is, in the vault as listed: `files` and `folders`, or as last known (`provisional`). */
export const dailyNotePlace = (
  day: Day,
  { dailyNotesFolder: set, subfolders, off }: SettingsShown,
  files: VaultFiles | undefined,
  folders: readonly NotePath[] | undefined,
  provisional: boolean,
): DailyNotePlace => {
  if (off !== undefined) {
    return off._tag === "NotRead" ? { _tag: "NotKnown" } : { _tag: "SettingsOff", off };
  }
  if (files === undefined || folders === undefined) return { _tag: "NotKnown" };
  if (set === undefined) return { _tag: "NoFolder", missing: undefined };
  // As the vault writes it, which may be another way than the settings do.
  const folder = folders.find((each) => nfc(each) === nfc(set));
  if (folder === undefined) {
    return provisional ? { _tag: "NotKnown" } : { _tag: "NoFolder", missing: set };
  }
  const there = dailyNoteOn(
    day,
    folder,
    subfolders,
    files.targets.map(({ path }) => path),
  );
  if (there !== undefined) return { _tag: "There", path: there };
  return provisional
    ? { _tag: "NotKnown" }
    : { _tag: "NotMade", path: newDailyNote(day, folder, subfolders) };
};

/** Where the daily note of `day` is now, as far as the settings have been read. */
export const useDailyNotePlace = (day: Day): DailyNotePlace => {
  const settings = useSettingsShown();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const provisional = useSyncExternalStore(listing.subscribe, listing.provisional);
  return useMemo(
    () => dailyNotePlace(day, settings, files, folders, provisional),
    [day, settings, files, folders, provisional],
  );
};
