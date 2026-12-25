import { FolderSettingDialog } from "./setting-dialogs.tsx";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** Chooses the folder of the daily notes (每日筆記) from the vault's, and sets it. It opens as it mounts. */
export const DailyNotesFolderDialog = (props: {
  /** It closed, whether a folder was chosen or not: to be unmounted. */
  readonly onEnd: () => void;
}) => {
  const settings = useVaultSettings();
  const { dailyNotesFolder } = useSettingsShown();
  return (
    <FolderSettingDialog
      title="每日筆記放在哪個目錄？"
      current={dailyNotesFolder}
      onChoose={(folder) => void settings.setDailyNotesFolder(folder)}
      onEnd={props.onEnd}
    />
  );
};
