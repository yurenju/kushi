import { useId, useSyncExternalStore } from "react";
import { nfc } from "@kushi/core/core/vault/index.ts";
import { rich, t } from "../../lib/i18n/index.ts";
import { FolderIcon } from "../icons.tsx";
import { useToday } from "../tasks/use-today.ts";
import { useDailyNotePlace } from "../vault/daily-note-place.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { PathSetting } from "./path-setting.tsx";
import { Row, Section } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { SubfolderChoices } from "./subfolder-choices.tsx";
import { TemplateRow } from "./template-row.tsx";
import { DailyNotesFolderDialog } from "./daily-notes-folder-dialog.tsx";
import { offReason } from "./off-reason.ts";
import { useReadSettings, useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/**
 * 每日筆記, first on the settings page: the folder the daily notes are in,
 * the folders new ones go into below it, the template they start from, and
 * where that has today's.
 * It goes with the vault, so every device has the same.
 */
export const DailyNotesSection = () => {
  const settings = useVaultSettings();
  useReadSettings();
  const { dailyNotesFolder: folder, subfolders, off } = useSettingsShown();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const { clock } = useSaving();
  const today = useToday(clock);
  const place = useDailyNotePlace(today);
  const ids = useId();
  const missing =
    folder !== undefined &&
    !listing.provisional() &&
    folders?.some((each) => nfc(each) === nfc(folder)) === false
      ? folder
      : undefined;
  const reason = off === undefined ? undefined : offReason(off);
  return (
    <Section name={t(settingsMessages.dailyNotes)} description={t(settingsMessages.goesWithVault)}>
      <Row
        name={t(settingsMessages.dailyFolder)}
        nameId={`${ids}-name`}
        description={t(settingsMessages.dailyFolderAbout, { example: "2026-12-23.md" })}
      >
        <PathSetting
          nameId={`${ids}-name`}
          icon={<FolderIcon />}
          value={folder ?? t(settingsMessages.notChosen)}
          isSet={folder !== undefined}
          missing={
            missing === undefined ? undefined : t(settingsMessages.folderGone, { folder: missing })
          }
          unreadable={
            reason === undefined
              ? undefined
              : {
                  reason,
                  onRetry:
                    off?._tag === "NewerSettingsFile" ? undefined : () => void settings.read(),
                }
          }
          dialog={DailyNotesFolderDialog}
          letGo={t(settingsMessages.noDailyNotes)}
          onLetGo={() => void settings.setDailyNotesFolder(undefined)}
        />
      </Row>
      <Row
        name={t(settingsMessages.subfolders)}
        nameId={`${ids}-subfolders`}
        description={t(settingsMessages.subfoldersAbout)}
      >
        <SubfolderChoices
          labelledBy={`${ids}-subfolders`}
          folder={folder}
          day={today}
          chosen={subfolders}
          disabled={off !== undefined}
          onChoose={(chosen) => void settings.setSubfolders(chosen)}
        />
      </Row>
      <TemplateRow />
      {(place._tag === "There" || place._tag === "NotMade") && (
        <p className="settings-outcome">
          {rich(
            place._tag === "There" ? settingsMessages.todayIsAt : settingsMessages.todayWillBeAt,
            { path: <strong>{place.path}</strong> },
          )}
        </p>
      )}
    </Section>
  );
};
