import { useSyncExternalStore } from "react";
import {
  childPath,
  type MoveDestination,
  moveDestinations,
  nameOf,
  type NotePath,
  type VaultEntry,
} from "@kushi/core/core/vault/index.ts";
import { type PathChoice, PathDialog } from "./path-dialog.tsx";
import { useMoveEntry } from "./moving.ts";
import { useVaultListing } from "./vault-listing.ts";
import { movingMessages } from "./moving.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What the dialog lists until the vault is first listed. */
const NOTHING_LISTED: readonly VaultEntry[] = [];

/**
 * 搬移到…, the one flow wherever it starts (the file tree's menu, ⋯, the
 * command palette): the dialog for `moving`, and a folder chosen moves it
 * there (`useMoveEntry`: its links rewritten, an open note following it, a
 * notice when it fails). The note open moved, the file tree opens the
 * folders above its new path. What follows is the caller's, by where it
 * started: the file tree focuses the row.
 */
export const MoveEntryDialog = (props: {
  /** What is moved; undefined while the dialog is closed. */
  readonly moving: NotePath | undefined;
  /** The dialog closed, a folder chosen or not: `moving` is to be undefined. */
  readonly onEnd: () => void;
  /** `from` moved to `to`; called before the vault is listed again. */
  readonly onMoved?: (from: NotePath, to: NotePath) => void;
  /** `from` did not move, or a folder only partly; a notice says why. */
  readonly onNotMoved?: (from: NotePath) => void;
  /** Closed without moving. */
  readonly onClose?: (from: NotePath) => void;
}) => {
  const moveEntry = useMoveEntry();
  const listing = useVaultListing();
  const entries = useSyncExternalStore(listing.subscribe, listing.tree) ?? NOTHING_LISTED;
  return (
    <MoveDialog
      moving={props.moving}
      entries={entries}
      onMove={(from, folder) => {
        props.onEnd();
        const to = childPath(folder, nameOf(from));
        void moveEntry(from, to, { onMoved: () => props.onMoved?.(from, to) }).then((moved) => {
          if (!moved) props.onNotMoved?.(from);
        });
      }}
      onClose={(from) => {
        props.onEnd();
        props.onClose?.(from);
      }}
    />
  );
};

/** Why a move to `destination` is not made (TextField in docs/design-system.md). */
const takenText = (folder: NotePath | undefined, taken: string): string =>
  folder === undefined
    ? t(movingMessages.topHas, { name: taken })
    : t(movingMessages.folderHas, { folder: nameOf(folder), name: taken });

/** A place to move to, as the dialog lists it. */
const choiceOf = ({ folder, here, taken }: MoveDestination): PathChoice => ({
  path: folder,
  ...(here ? { note: t(movingMessages.here) } : {}),
  ...(taken === undefined
    ? {}
    : { note: t(movingMessages.has, { name: taken }), problem: takenText(folder, taken) }),
});

type MoveDialogProps = {
  /** What is moved; undefined while the dialog is closed. */
  readonly moving: NotePath | undefined;
  /** The vault as last listed. */
  readonly entries: readonly VaultEntry[];
  /** A folder was chosen, other than the one `moving` is in (undefined for the root). */
  readonly onMove: (from: NotePath, folder: NotePath | undefined) => void;
  /** Closed without moving: Esc, a click outside, 取消, or the folder it is already in. */
  readonly onClose: (path: NotePath) => void;
};

/**
 * 搬移到…: every folder of the vault the entry can go to, the root first
 * (`PathDialog`); a folder already holding the name, in any case, is said
 * and not moved to.
 */
export const MoveDialog = (props: MoveDialogProps) => {
  const { moving, entries } = props;
  const destinations = moving === undefined ? [] : moveDestinations(entries, moving);
  return (
    <PathDialog
      open={moving !== undefined}
      kind="folder"
      title={t(movingMessages.title, { name: moving === undefined ? "" : nameOf(moving) })}
      choices={destinations.map(choiceOf)}
      action={t(movingMessages.move)}
      onEnd={(chosen) => {
        if (moving === undefined) return;
        const here = destinations.find(({ folder }) => folder === chosen?.path)?.here;
        if (chosen === undefined || here === true) props.onClose(moving);
        else props.onMove(moving, chosen.path);
      }}
    />
  );
};
