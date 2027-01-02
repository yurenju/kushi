import { useId, useSyncExternalStore } from "react";
import { type FolderPlace, VAULT_TOP } from "@kushi/core/core/settings/index.ts";
import { nfc } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { FolderIcon } from "../icons.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { PathSetting } from "./path-setting.tsx";
import { PlaceSettingDialog } from "./setting-dialogs.tsx";
import { Row, Section } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { MainNoteTemplateRow } from "./template-row.tsx";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** Chooses where the folders made for tasks (任務的目錄) go, and sets it. It opens as it mounts. */
const TaskFolderDialog = (props: { readonly onEnd: () => void }) => {
  const settings = useVaultSettings();
  const { taskFolder } = useSettingsShown();
  return (
    <PlaceSettingDialog
      title={t(settingsMessages.taskFolderQuestion)}
      current={taskFolder}
      onChoose={(folder) => void settings.setTaskFolder(folder)}
      onEnd={props.onEnd}
    />
  );
};

/** Whether the folder `place` is one the vault, all listed, does not have. */
export const usePlaceGone = (place: FolderPlace | undefined): boolean => {
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  return (
    place !== undefined &&
    place !== VAULT_TOP &&
    !listing.provisional() &&
    folders?.some((each) => nfc(each) === nfc(place)) === false
  );
};

/** `place` in words. */
export const placeName = (place: FolderPlace): string =>
  place === VAULT_TOP ? t(settingsMessages.vaultTop) : place;

/**
 * 任務的目錄 on the settings page: where a folder made for a task goes, and
 * the note its main note (主筆記) starts from. It goes with the vault.
 */
export const TaskFoldersSection = () => {
  const settings = useVaultSettings();
  const { taskFolder } = useSettingsShown();
  const isGone = usePlaceGone(taskFolder);
  const nameId = useId();
  return (
    <Section name={t(settingsMessages.taskFolders)} description={t(settingsMessages.goesWithVault)}>
      <Row
        name={t(settingsMessages.taskFolder)}
        nameId={nameId}
        description={t(settingsMessages.taskFolderAbout)}
      >
        <PathSetting
          nameId={nameId}
          icon={<FolderIcon />}
          value={taskFolder === undefined ? t(settingsMessages.notChosen) : placeName(taskFolder)}
          isSet={taskFolder !== undefined}
          missing={
            isGone && taskFolder !== undefined
              ? t(settingsMessages.folderGone, { folder: taskFolder })
              : undefined
          }
          dialog={TaskFolderDialog}
          letGo={t(settingsMessages.noTaskFolder)}
          onLetGo={() => void settings.setTaskFolder(undefined)}
        />
      </Row>
      <MainNoteTemplateRow />
    </Section>
  );
};
