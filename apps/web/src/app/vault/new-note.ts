import {
  type NewFileKind,
  type NotePath,
  untitledNotePath,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { useOpening } from "../panes/panes.tsx";
import { showClosableWarning, useNotices } from "../notice/notices.ts";
import { useMoves } from "./moves.ts";
import { showNotCreated } from "./not-created.ts";
import { whyRenamingOff, showRenamingOff, useRemoteStatus } from "./remote-status.ts";
import { useSaving } from "./saving-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { namingMessages } from "./naming.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { fileNameMessages } from "./file-names.messages.ts";

/** How many 未命名 names 新增筆記 tries, each taken outside Kushi meanwhile, before it gives up. */
const NEW_NOTE_ATTEMPTS = 5;

/** Makes an empty note or canvas in a folder, the root when undefined; resolves to its path, undefined when it was not made. */
type MakeUntitled = (
  folder: NotePath | undefined,
  kind: NewFileKind,
) => Promise<NotePath | undefined>;

/**
 * Makes an empty file in `vault` under the first free 未命名 name. A name
 * taken outside Kushi since the vault was listed is listed again and the
 * next one tried, a few times at most; a notice says why when none is made.
 */
const useMakeUntitled = (vault: Vault): MakeUntitled => {
  const listing = useVaultListing();
  const notices = useNotices();
  return async (folder, kind) => {
    const tried: NotePath[] = [];
    const untitled = t(fileNameMessages.untitled);
    for (let attempt = 0; attempt < NEW_NOTE_ATTEMPTS; attempt += 1) {
      const path = untitledNotePath(folder, untitled, listing.tree() ?? [], tried, kind);
      const made = await vault.createNote(path, "");
      if (made._tag === "Ok") return path;
      const { error } = made;
      const tryNext = match(error, {
        // Taken outside Kushi since the vault was listed: the next name is tried.
        AlreadyExists: () => true,
        FileNotFound: () => false,
        NoteTooLarge: () => false,
        VaultAccessFailed: () => false,
      });
      if (!tryNext) {
        showNotCreated(notices, path, error);
        return undefined;
      }
      tried.push(path);
      await listing.list();
    }
    showClosableWarning(
      notices,
      "new-note-failed",
      t(kind === "canvas" ? namingMessages.noFreeCanvasName : namingMessages.noFreeNoteName, {
        name: untitled,
      }),
    );
    return undefined;
  };
};

/**
 * 新增 Canvas in `vault`, as `useNewNote` makes a note: an empty canvas in
 * `folder`, which is opened. It is named in the file tree, as any file.
 */
export const useNewCanvas = (
  vault: Vault,
): ((folder: NotePath | undefined, onMade?: (path: NotePath) => void) => Promise<void>) => {
  const make = useMakeUntitled(vault);
  const listing = useVaultListing();
  const opening = useOpening();
  return async (folder, onMade) => {
    const path = await make(folder, "canvas");
    if (path === undefined) return;
    onMade?.(path);
    void listing.list();
    opening.open({ kind: "file", path });
  };
};

/**
 * 新增筆記 in `vault`, the open vault, for the file tree's menu and for the
 * command (the sidebar's ＋ 新增筆記, the command palette), so all go the
 * same way. Makes a note in `folder` (the root when undefined) under the
 * first free 未命名 name (`useMakeUntitled`), calls `onMade` and opens
 * the note, its note name to be typed. While
 * renaming is off (`whyRenamingOff`), as offline on a remote vault, the note is
 * made all the same (ADR 0011), but cannot be named: the caret goes to its
 * text, and a notice says why.
 */
export const useNewNote = (
  vault: Vault,
): ((folder: NotePath | undefined, onMade?: (path: NotePath) => void) => Promise<void>) => {
  const listing = useVaultListing();
  const notices = useNotices();
  const { openNotes } = useSaving();
  const opening = useOpening();
  const namingOff = whyRenamingOff(useRemoteStatus(vault));

  const make = useMakeUntitled(vault);
  const moves = useMoves();

  return async (folder, onMade) => {
    const path = await make(folder, "md");
    if (path === undefined) return;
    moves.toBeNamed(path);
    onMade?.(path);
    void listing.list();
    if (namingOff !== undefined) {
      openNotes.focusOnceOpen(path);
      showRenamingOff(notices, namingOff);
    } else {
      openNotes.editName(path);
    }
    opening.open({ kind: "file", path });
  };
};
