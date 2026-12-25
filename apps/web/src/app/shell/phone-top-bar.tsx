import { Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { BackIcon, CalendarIcon, FolderIcon, SearchIcon, TasksIcon } from "../icons.tsx";
import { FolderPageTitle } from "../vault/folder-page.tsx";
import { useSaving } from "../vault/saving-context.ts";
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
      <Link to="/tasks" className="top-bar-button" aria-label={t(sidebarMessages.tasks)}>
        <TasksIcon />
      </Link>
      <Link
        to="/f/$"
        params={{ _splat: props.filterFolder ?? "" }}
        className="top-bar-button"
        aria-label={t(sidebarMessages.browse)}
      >
        <FolderIcon />
      </Link>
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
 * and, in the middle, where the page is.
 */
export const PhoneTopBarStart = (props: { readonly page: PhonePageInPane }) => {
  const { page } = props;
  const vault = useVault();
  const navigate = useNavigate();
  const { listEntry } = useRouteContext({ from: "__root__" });
  const goUp = page.kind === "folder" ? page.goUp : undefined;
  return (
    <>
      <button
        // Made again for each folder, so that the focus goes to the new page.
        key={page.kind === "folder" ? `folder:${page.folder ?? ""}` : "note"}
        type="button"
        className="top-bar-button"
        aria-label={t(
          goUp === undefined ? sidebarMessages.backToList : sidebarMessages.upOneFolder,
        )}
        onClick={goUp ?? listEntry.goToList}
      >
        <BackIcon />
      </button>
      {page.kind === "note" && (
        <NotePlace onBrowse={(to) => void navigate({ to: "/f/$", params: { _splat: to } })} />
      )}
      {page.kind === "folder" && !page.gone && (
        <FolderPageTitle
          key={page.folder ?? ""}
          name={page.folder === undefined ? vault.name : nameOf(page.folder)}
        />
      )}
    </>
  );
};
