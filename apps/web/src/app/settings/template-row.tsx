import { type ComponentType, useId, useSyncExternalStore } from "react";
import {
  folderOf,
  nameOf,
  nfc,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { NoteIcon } from "../icons.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { PathSetting } from "./path-setting.tsx";
import { NoteSettingDialog } from "./setting-dialogs.tsx";
import { Row } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** What a template has where the date is to go, as it is typed. */
const DATE = "{{date}}";

/** The note `path`, by its name, and the folder it is in below. */
const Shown = (props: { readonly path: NotePath }) => {
  const folder = folderOf(props.path);
  return (
    <>
      <span>{withoutNoteExtension(nameOf(props.path))}</span>
      {folder !== undefined && <span className="settings-box-folder">{folder}</span>}
    </>
  );
};

/** A row for the note new notes start from (範本), or for none. */
const NoteRow = (props: {
  readonly name: string;
  readonly description: string;
  readonly template: NotePath | undefined;
  readonly dialog: ComponentType<{ readonly onEnd: () => void }>;
  readonly onLetGo: () => void;
}) => {
  const { template } = props;
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  const nameId = useId();
  const missing =
    template !== undefined &&
    !listing.provisional() &&
    files?.targets.some(({ path }) => nfc(path) === nfc(template)) === false;
  return (
    <Row name={props.name} nameId={nameId} description={props.description}>
      <PathSetting
        nameId={nameId}
        icon={<NoteIcon />}
        value={
          template === undefined ? t(settingsMessages.noTemplateSet) : <Shown path={template} />
        }
        isSet={template !== undefined}
        missing={
          missing
            ? t(settingsMessages.templateGone, { note: withoutNoteExtension(template) })
            : undefined
        }
        dialog={props.dialog}
        letGo={t(settingsMessages.noTemplate)}
        onLetGo={props.onLetGo}
      />
    </Row>
  );
};

const DailyTemplateDialog = (props: { readonly onEnd: () => void }) => {
  const settings = useVaultSettings();
  const { template } = useSettingsShown();
  return (
    <NoteSettingDialog
      title={t(settingsMessages.templateQuestion)}
      current={template}
      onChoose={(path) => void settings.setTemplate(path)}
      onEnd={props.onEnd}
    />
  );
};

/** 範本 on the settings page: the note new daily notes start from. */
export const TemplateRow = () => {
  const settings = useVaultSettings();
  const { template } = useSettingsShown();
  return (
    <NoteRow
      name={t(settingsMessages.template)}
      description={t(settingsMessages.templateAbout, { placeholder: DATE })}
      template={template}
      dialog={DailyTemplateDialog}
      onLetGo={() => void settings.setTemplate(undefined)}
    />
  );
};

const MainNoteTemplateDialog = (props: { readonly onEnd: () => void }) => {
  const settings = useVaultSettings();
  const { taskTemplate } = useSettingsShown();
  return (
    <NoteSettingDialog
      title={t(settingsMessages.mainNoteTemplateQuestion)}
      current={taskTemplate}
      onChoose={(path) => void settings.setTaskTemplate(path)}
      onEnd={props.onEnd}
    />
  );
};

/** 主筆記的範本 on the settings page: the note new main notes (主筆記) start from. */
export const MainNoteTemplateRow = () => {
  const settings = useVaultSettings();
  const { taskTemplate } = useSettingsShown();
  return (
    <NoteRow
      name={t(settingsMessages.mainNoteTemplate)}
      description={t(settingsMessages.mainNoteTemplateAbout, { placeholder: DATE })}
      template={taskTemplate}
      dialog={MainNoteTemplateDialog}
      onLetGo={() => void settings.setTaskTemplate(undefined)}
    />
  );
};
