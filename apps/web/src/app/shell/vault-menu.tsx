import { ChevronDownIcon } from "../icons.tsx";
import type { CommandActions } from "./commands.ts";
import { MenuButton } from "./menu-button.tsx";
import { sidebarMessages } from "./sidebar.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * The vault menu (筆記庫選單, AppShell in docs/design-system.md): the open
 * vault's name at the top of the sidebar, or of the list page in the phone
 * layout, a button for a menu of what acts on the whole vault or the app.
 * 活動紀錄 is there only for a vault on a server, as its command has an
 * action only there. In the phone layout it opens as a Bottom Sheet.
 */
export const VaultMenu = (props: {
  readonly vaultName: string;
  readonly actions: CommandActions;
}) => {
  return (
    <MenuButton
      commands={[["activityLog", "trash", "switchVault"], ["markProblem"], ["settings"]]}
      actions={props.actions}
      className="vault-menu-button"
      menuClassName="vault-menu"
      title={props.vaultName}
      sheetLabel={t(sidebarMessages.vaultMenu)}
    >
      <span className="vault-menu-name">{props.vaultName}</span>
      <ChevronDownIcon />
    </MenuButton>
  );
};
