import { nameOf, type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { MenuButton } from "./menu-button.tsx";
import { MoreIcon } from "../icons.tsx";
import { useTitlesNow } from "../tasks/main-note-titles.ts";
import type { CommandActions } from "./commands.ts";
import { sidebarMessages } from "./sidebar.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * The top bar's ⋯, the menu of the note open (這篇筆記的選單; AppShell and
 * Menu in docs/design-system.md): 向右分割 / 改名、搬移到… / 列印… / 刪除. The vault's and the
 * app's actions are in the vault menu (VaultMenu). The shell shows it only
 * while a note is open.
 */
export const NoteMenu = (props: { readonly note: NotePath; readonly actions: CommandActions }) => {
  // A main note (主筆記) is called as its task.
  const title = useTitlesNow().get(props.note) ?? withoutNoteExtension(nameOf(props.note));
  return (
    <MenuButton
      commands={[["splitRight"], ["renameNote", "moveNote"], ["print"], ["deleteNote"]]}
      actions={props.actions}
      className="top-bar-button"
      label={t(sidebarMessages.noteMenu)}
      sheetLabel={t(sidebarMessages.noteMenu)}
      sheetTitle={title}
    >
      <MoreIcon />
    </MenuButton>
  );
};
