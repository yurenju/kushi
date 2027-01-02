import { useRouteContext } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { taskShownIn, useOpening, usePaneItem } from "../panes/panes.tsx";
import { trashedShownIn } from "../panes/trash-item.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { BackIcon, FolderIcon } from "../icons.tsx";
import { useHistoryBack } from "../history/history-back.ts";
import { useTaskBack } from "../tasks/task-back.ts";
import { useTrashBack } from "../trash/trash-back.ts";
import { FolderPageTitle } from "../vault/folder-page.tsx";
import { useShownPath } from "../vault/moves.ts";
import { useVault } from "../vault/vault-context.ts";
import { NotePlace } from "./breadcrumb.tsx";
import type { CommandActions } from "./commands.ts";
import { phoneBarMessages } from "./phone-bar.messages.ts";
import { VaultMenu } from "./vault-menu.tsx";
import { sidebarMessages } from "./sidebar.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** The page in a pane (窗格) the phone layout shows (MobileShell in docs/design-system.md), as its top bar needs it. */
export type PhonePageInPane =
  | {
      readonly kind: "folder";
      /** Undefined for the root. */
      readonly folder: NotePath | undefined;
      /** Whether there is no such folder. */
      readonly gone: boolean;
      /** Up one folder; undefined where only the list is above. */
      readonly goUp: (() => void) | undefined;
    }
  /** A note's, or any other laid out as one. */
  | { readonly kind: "note" };

/** The list page's top bar: the vault menu, the sync status, and the way to the folders. */
export const ListTopBar = (props: {
  readonly actions: CommandActions;
  readonly filterFolder: NotePath | undefined;
  readonly syncStatus: ReactNode;
}) => {
  const vault = useVault();
  return (
    // Nothing is written on this page, so it never fades out.
    <header className="top-bar" data-immersed={false}>
      <VaultMenu vaultName={vault.name} actions={props.actions} />
      {props.syncStatus}
      <PaneLink
        item={{ kind: "folder", path: props.filterFolder ?? "" }}
        className="top-bar-button"
        aria-label={t(sidebarMessages.browse)}
      >
        <FolderIcon />
      </PaneLink>
    </header>
  );
};

/** The whole top bar while a text is written in (編輯): that it is, and the way back to reading. */
export const WritingTopBar = (props: { readonly onDone: () => void }) => (
  <>
    <p className="writing-now" role="status">
      {t(phoneBarMessages.writing)}
    </p>
    <button
      type="button"
      className="top-bar-button writing-done"
      onClick={({ currentTarget }) => {
        const pane = currentTarget.closest(".pane");
        props.onDone();
        // The button goes; the text keeps the focus, for a screen reader and the keys that scroll.
        pane?.querySelector<HTMLElement>("[data-reading]")?.focus({ preventScroll: true });
      }}
    >
      {t(phoneBarMessages.done)}
    </button>
  </>
);

/**
 * The start of a pane's top bar in the phone layout, up to the sync status: ‹
 * and, in the middle, where the page is. ‹ leads up to the list, or a folder,
 * but from the page of a task (任務內頁) or of a deleted file, and from the change history (修改紀錄) of a note, back to where that was opened.
 */
export const PhoneTopBarStart = (props: { readonly page: PhonePageInPane }) => {
  const { page } = props;
  const vault = useVault();
  const shownPath = useShownPath();
  const opening = useOpening();
  const { listEntry } = useRouteContext({ from: "__root__" });
  const paneItem = usePaneItem();
  const task = taskShownIn(paneItem);
  const goBack = useTaskBack();
  const isInTrash = trashedShownIn(paneItem) !== undefined;
  const goToTrash = useTrashBack();
  const historyBack = useHistoryBack();
  const isInHistory = paneItem.kind === "history";
  const goUp = page.kind === "folder" ? page.goUp : undefined;
  return (
    <>
      <button
        // Made again for each folder, so that the focus goes to the new page.
        key={page.kind === "folder" ? `folder:${page.folder ?? ""}` : "note"}
        type="button"
        className="top-bar-button"
        aria-label={t(
          task !== undefined || isInTrash || isInHistory
            ? sidebarMessages.back
            : goUp === undefined
              ? sidebarMessages.backToList
              : sidebarMessages.upOneFolder,
        )}
        onClick={
          task !== undefined
            ? () => goBack(task)
            : isInTrash
              ? goToTrash
              : isInHistory
                ? () => historyBack(paneItem)
                : (goUp ?? listEntry.goToList)
        }
      >
        <BackIcon />
      </button>
      {page.kind === "note" && (
        <NotePlace onBrowse={(to) => opening.open({ kind: "folder", path: to })} />
      )}
      {page.kind === "folder" && !page.gone && (
        <FolderPageTitle
          key={page.folder ?? ""}
          name={page.folder === undefined ? vault.name : nameOf(shownPath(page.folder))}
        />
      )}
    </>
  );
};
