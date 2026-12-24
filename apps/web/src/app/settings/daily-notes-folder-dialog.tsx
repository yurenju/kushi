import { useSyncExternalStore } from "react";
import { nfc } from "@kushi/core/core/vault/index.ts";
import { PathDialog } from "../vault/path-dialog.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** Chooses the folder of the daily notes (每日筆記) from the vault's, and sets it. It opens as it mounts. */
export const DailyNotesFolderDialog = (props: {
  /** It closed, whether a folder was chosen or not: to be unmounted. */
  readonly onEnd: () => void;
}) => {
  const settings = useVaultSettings();
  const { dailyNotesFolder: current } = useSettingsShown();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  return (
    <PathDialog
      open
      kind="目錄"
      title="每日筆記放在哪個目錄？"
      choices={(folders ?? []).map((folder) => ({
        path: folder,
        ...(current !== undefined && nfc(folder) === nfc(current) ? { note: "目前的" } : {}),
      }))}
      action="選擇"
      onEnd={(chosen) => {
        props.onEnd();
        if (chosen !== undefined) void settings.setDailyNotesFolder(chosen.path);
      }}
    />
  );
};
