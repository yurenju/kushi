import { useId, useSyncExternalStore } from "react";
import { VAULT_TOP } from "@kushi/core/core/settings/index.ts";
import { nfc } from "@kushi/core/core/vault/index.ts";
import { FolderIcon } from "../icons.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { PathSetting } from "./path-setting.tsx";
import { PlaceSettingDialog, VAULT_TOP_NAME } from "./setting-dialogs.tsx";
import { Row, Section } from "./setting-rows.tsx";
import { MainNoteTemplateRow } from "./template-row.tsx";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** Chooses where the folders made for tasks (任務的目錄) go, and sets it. It opens as it mounts. */
export const TaskFolderDialog = (props: { readonly onEnd: () => void }) => {
  const settings = useVaultSettings();
  const { taskFolder } = useSettingsShown();
  return (
    <PlaceSettingDialog
      title="任務的目錄放在哪裡？"
      current={taskFolder}
      onChoose={(folder) => void settings.setTaskFolder(folder)}
      onEnd={props.onEnd}
    />
  );
};

/** Whether the folder set for those of tasks is one the vault, all listed, does not have. */
export const useTaskFolderGone = (): boolean => {
  const { taskFolder } = useSettingsShown();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  return (
    taskFolder !== undefined &&
    taskFolder !== VAULT_TOP &&
    !listing.provisional() &&
    folders?.some((each) => nfc(each) === nfc(taskFolder)) === false
  );
};

/** Where the folders of tasks are set to go, in words; undefined while that is nowhere. */
export const useTaskFolderName = (): string | undefined => {
  const { taskFolder } = useSettingsShown();
  return taskFolder === VAULT_TOP ? VAULT_TOP_NAME : taskFolder;
};

/**
 * 任務的目錄 on the settings page: where a folder made for a task goes, and
 * the note its main note (主筆記) starts from. It goes with the vault.
 */
export const TaskFoldersSection = () => {
  const settings = useVaultSettings();
  const { taskFolder } = useSettingsShown();
  const placeName = useTaskFolderName();
  const isGone = useTaskFolderGone();
  const nameId = useId();
  return (
    <Section name="任務的目錄" description="跟著筆記庫，每台裝置都一樣。">
      <Row
        name="放在哪裡"
        nameId={nameId}
        description="為任務建立新的目錄時放在這裡，已經連結的不會搬動。"
      >
        <PathSetting
          nameId={nameId}
          icon={<FolderIcon />}
          value={placeName ?? "還沒選"}
          isSet={taskFolder !== undefined}
          missing={
            isGone
              ? `找不到「${taskFolder}」，可能被搬走或刪掉了。重新選一個，或把它放回來。`
              : undefined
          }
          dialog={TaskFolderDialog}
          letGo="不指定目錄"
          onLetGo={() => void settings.setTaskFolder(undefined)}
        />
      </Row>
      <MainNoteTemplateRow />
    </Section>
  );
};
