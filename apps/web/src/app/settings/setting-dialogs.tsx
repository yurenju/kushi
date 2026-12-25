import { useSyncExternalStore } from "react";
import { dayNamed } from "@kushi/core/core/daily-notes/index.ts";
import { isNote, nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { type PathChoice, PathDialog } from "../vault/path-dialog.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";

type SettingDialogProps = {
  readonly title: string;
  /** What is set now, said so beside it. */
  readonly current: NotePath | undefined;
  readonly onChoose: (path: NotePath) => void;
  /** It closed, whether one was chosen or not: to be unmounted. */
  readonly onEnd: () => void;
};

const choicesOf = (
  paths: readonly NotePath[],
  current: NotePath | undefined,
): readonly PathChoice[] =>
  paths.map((path) => ({
    path,
    ...(current !== undefined && nfc(path) === nfc(current) ? { note: "目前的" } : {}),
  }));

/** Chooses a folder for a setting from the vault's. It opens as it mounts. */
export const FolderSettingDialog = (props: SettingDialogProps) => {
  const { title, current, onChoose, onEnd } = props;
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  return (
    <PathDialog
      open
      kind="目錄"
      title={title}
      choices={choicesOf(folders ?? [], current)}
      action="選擇"
      onEnd={(chosen) => {
        onEnd();
        if (chosen?.path !== undefined) onChoose(chosen.path);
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
      kind="筆記"
      title={title}
      choices={choicesOf([...others, ...ofDays], current)}
      action="選擇"
      onEnd={(chosen) => {
        onEnd();
        if (chosen?.path !== undefined) onChoose(chosen.path);
      }}
    />
  );
};
