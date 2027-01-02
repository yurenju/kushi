import { MenuButton } from "./menu-button.tsx";
import { MoreIcon } from "../icons.tsx";
import { NoteLength } from "../vault/word-count.tsx";
import type { CommandActions } from "./commands.ts";
import { sidebarMessages } from "./sidebar.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * The top bar's ⋯, the menu of the note open (這篇筆記的選單; AppShell and
 * Menu in docs/design-system.md): 向右分割 / 全部收合、全部展開 / 改名 (修改標題、改檔名… for one with a title of its own)、搬移到…、修改紀錄 / 發布… or 更新網站上的文章…、取消發布… / 列印… / 刪除, under how long the note is (字數、字元數). The phone layout
 * has the same in 更多 (`PhoneBar`). The vault's and the
 * app's actions are in the vault menu (VaultMenu). The shell shows it only
 * while a note is open.
 */
export const NoteMenu = (props: { readonly actions: CommandActions }) => {
  return (
    <MenuButton
      commands={[
        ["splitRight"],
        ["foldAll", "unfoldAll"],
        ["renameNote", "editNoteTitle", "renameNoteFile", "moveNote", "changeHistory"],
        ["publishNote", "updateArticle", "unpublishArticle"],
        ["print"],
        ["deleteNote"],
      ]}
      actions={props.actions}
      className="top-bar-button"
      label={t(sidebarMessages.noteMenu)}
      sheetLabel={t(sidebarMessages.noteMenu)}
      about={<NoteLength />}
    >
      <MoreIcon />
    </MenuButton>
  );
};
