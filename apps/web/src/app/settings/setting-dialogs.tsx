import { useSyncExternalStore } from "react";
import { dayNamed } from "@kushi/core/core/daily-notes/index.ts";
import { type FolderPlace, VAULT_TOP } from "@kushi/core/core/settings/index.ts";
import { isNote, nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { type PathChoice, PathDialog } from "../vault/path-dialog.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { settingsMessages } from "./settings.messages.ts";

type SettingDialogProps<Place = NotePath> = {
  readonly title: string;
  /** What is set now, said so beside it. */
  readonly current: Place | undefined;
  readonly onChoose: (path: Place) => void;
  /** It closed, whether one was chosen or not: to be unmounted. */
  readonly onEnd: () => void;
};

const choicesOf = (
  paths: readonly NotePath[],
  current: NotePath | undefined,
): readonly PathChoice[] =>
  paths.map((path) => ({
    path,
    ...(current !== undefined && nfc(path) === nfc(current)
      ? { note: t(settingsMessages.current) }
      : {}),
  }));

/** Chooses a folder for a setting from the vault's. It opens as it mounts. */
export const FolderSettingDialog = (props: SettingDialogProps) => {
  const { title, current, onChoose, onEnd } = props;
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  return (
    <PathDialog
      open
      kind="folder"
      title={title}
      choices={choicesOf(folders ?? [], current)}
      action={t(commonMessages.choose)}
      onEnd={(chosen) => {
        onEnd();
        if (chosen?.path !== undefined) onChoose(chosen.path);
      }}
    />
  );
};

/** `FolderSettingDialog`, for a place that may be the vault's top level too, which is listed first. */
export const PlaceSettingDialog = (props: SettingDialogProps<FolderPlace>) => {
  const { title, current, onChoose, onEnd } = props;
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const isTop = current === VAULT_TOP;
  return (
    <PathDialog
      open
      kind="folder"
      title={title}
      choices={[
        {
          path: undefined,
          note: t(isTop ? settingsMessages.vaultTopCurrent : settingsMessages.vaultTop),
        },
        ...choicesOf(folders ?? [], isTop ? undefined : current),
      ]}
      action={t(commonMessages.choose)}
      onEnd={(chosen) => {
        onEnd();
        if (chosen !== undefined) onChoose(chosen.path ?? VAULT_TOP);
      }}
    />
  );
};

/** Chooses a note for a setting from the vault's: a template (範本). It opens as it mounts. */
export const NoteSettingDialog = (props: SettingDialogProps) => {
  const { title, current, onChoose, onEnd } = props;
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const notes = (files ?? []).flatMap(({ path }) => (isNote(path) ? [path] : []));
  // The notes of days are many, and the last to be looked for here.
  const ofDays = notes.filter((path) => dayNamed(path) !== undefined);
  const others = notes.filter((path) => dayNamed(path) === undefined);
  return (
    <PathDialog
      open
      kind="note"
      title={title}
      choices={choicesOf([...others, ...ofDays], current)}
      action={t(commonMessages.choose)}
      onEnd={(chosen) => {
        onEnd();
        if (chosen?.path !== undefined) onChoose(chosen.path);
      }}
    />
  );
};
