import { useRouteContext } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { taskShownIn, useOpening, usePaneItem } from "../panes/panes.tsx";
import { PaneLink } from "../panes/pane-link.tsx";
import { BackIcon, CalendarIcon, FolderIcon, SearchIcon, TasksIcon } from "../icons.tsx";
import { useTaskBack } from "../tasks/task-back.ts";
import { FolderPageTitle } from "../vault/folder-page.tsx";
import { useSaving } from "../vault/saving-context.ts";
import { useShownPath } from "../vault/moves.ts";
import { useVault } from "../vault/vault-context.ts";
import { NotePlace } from "./breadcrumb.tsx";
import type { CommandActions } from "./commands.ts";
import { TodayLink } from "./today.tsx";
import { VaultMenu } from "./vault-menu.tsx";
import { sidebarMessages } from "./sidebar.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** The page the phone layout shows (MobileShell in docs/design-system.md), as `data-page` says it. */
export type PhonePage = { readonly kind: "list" } | PhonePageInPane;

/** One that is in a pane (窗格), as all but the list page are. */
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

/** The list page's top bar: the vault menu, the sync status, and the ways to the other pages. */
export const ListTopBar = (props: {
  readonly actions: CommandActions;
  readonly filterFolder: NotePath | undefined;
  readonly onSearch: () => void;
  readonly syncStatus: ReactNode;
}) => {
  const vault = useVault();
  const { clock } = useSaving();
  return (
    // Nothing is written on this page, so it never fades out.
    <header className="top-bar" data-immersed={false}>
      <VaultMenu vaultName={vault.name} actions={props.actions} />
      {props.syncStatus}
      <TodayLink clock={clock} className="top-bar-button" aria-label={t(sidebarMessages.today)}>
        <CalendarIcon />
      </TodayLink>
      <PaneLink
        item={{ kind: "tasks" }}
        className="top-bar-button"
        aria-label={t(sidebarMessages.tasks)}
      >
        <TasksIcon />
      </PaneLink>
      <PaneLink
        item={{ kind: "folder", path: props.filterFolder ?? "" }}
        className="top-bar-button"
        aria-label={t(sidebarMessages.browse)}
      >
        <FolderIcon />
      </PaneLink>
      <button
        type="button"
        className="top-bar-button"
        aria-label={t(sidebarMessages.search)}
        aria-haspopup="dialog"
        onClick={props.onSearch}
      >
        <SearchIcon />
      </button>
    </header>
  );
};

/**
 * The start of a pane's top bar in the phone layout, up to the sync status: ‹
 * and, in the middle, where the page is. ‹ leads up to the list, or a folder,
 * but from the page of a task (任務內頁) back to where that was opened.
 */
export const PhoneTopBarStart = (props: { readonly page: PhonePageInPane }) => {
  const { page } = props;
  const vault = useVault();
  const shownPath = useShownPath();
  const opening = useOpening();
  const { listEntry } = useRouteContext({ from: "__root__" });
  const task = taskShownIn(usePaneItem());
  const goBack = useTaskBack();
  const goUp = page.kind === "folder" ? page.goUp : undefined;
  return (
    <>
      <button
        // Made again for each folder, so that the focus goes to the new page.
        key={page.kind === "folder" ? `folder:${page.folder ?? ""}` : "note"}
        type="button"
        className="top-bar-button"
        aria-label={t(
          task !== undefined
            ? sidebarMessages.back
            : goUp === undefined
              ? sidebarMessages.backToList
              : sidebarMessages.upOneFolder,
        )}
        onClick={task === undefined ? (goUp ?? listEntry.goToList) : () => goBack(task)}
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
