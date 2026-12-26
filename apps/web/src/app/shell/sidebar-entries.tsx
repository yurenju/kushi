import type { MouseEvent, Ref } from "react";
import { shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { platform } from "../../editor/view/index.ts";
import { BackIcon, CalendarIcon, PlusIcon, SearchIcon, TasksIcon } from "../icons.tsx";
import { TodayLink } from "./today.tsx";
import { sidebarMessages } from "./sidebar.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * 搜尋 in the sidebar, under the vault menu (AppShell in
 * docs/design-system.md): opens the quick switcher, its shortcut at the end
 * of the row.
 */
export const SearchEntry = (props: { readonly onOpen: () => void }) => (
  <button type="button" className="sidebar-entry" aria-haspopup="dialog" onClick={props.onOpen}>
    <SearchIcon />
    {t(sidebarMessages.search)}
    <span className="sidebar-entry-shortcut">{shortcutLabel("quickSwitcher", platform())}</span>
  </button>
);

/** 今天 in the sidebar, under 搜尋: opens today, and is the current item there; its shortcut at the end of the row. */
export const TodayEntry = (props: { readonly clock: Clock }) => (
  <TodayLink clock={props.clock} className="sidebar-entry">
    <CalendarIcon />
    {t(sidebarMessages.today)}
    <span className="sidebar-entry-shortcut">{shortcutLabel("today", platform())}</span>
  </TodayLink>
);

/** 任務 in the sidebar, under 今天: opens the task page (任務頁), and is the current item there. */
export const TasksEntry = () => (
  <PaneLink item={{ kind: "tasks" }} className="sidebar-entry">
    <TasksIcon />
    {t(sidebarMessages.tasks)}
  </PaneLink>
);

/**
 * Has a button do `run` once for a double click: its second press would
 * take the focus from the new note's name, and its second click would make
 * another note.
 */
const onceEvenDoubleClicked = (run: () => void) => ({
  onMouseDown: (event: MouseEvent) => {
    if (event.detail > 1) event.preventDefault();
  },
  onClick: (event: MouseEvent) => {
    if (event.detail <= 1) run();
  },
});

/** ＋ 新增筆記 at the bottom of the sidebar: makes a note where `newNote` in vault-shell.tsx says. */
export const NewNoteEntry = (props: { readonly onNewNote: () => void }) => (
  <button type="button" className="sidebar-entry" {...onceEvenDoubleClicked(props.onNewNote)}>
    <PlusIcon />
    {t(sidebarMessages.newNote)}
  </button>
);

/** ＋ at the bottom right of a page of notes in the phone layout (MobileShell in docs/design-system.md). */
export const NewNoteButton = (props: { readonly onNewNote: () => void }) => (
  <button
    type="button"
    className="add-button new-note-button"
    aria-label={t(sidebarMessages.newNote)}
    {...onceEvenDoubleClicked(props.onNewNote)}
  >
    <PlusIcon />
  </button>
);

/** 瀏覽目錄… at the bottom of the sidebar: shows the file tree in place of the note list. */
export const BrowseFoldersEntry = (props: {
  readonly ref: Ref<HTMLButtonElement>;
  readonly onBrowse: () => void;
}) => (
  <button ref={props.ref} type="button" className="sidebar-entry" onClick={props.onBrowse}>
    {t(sidebarMessages.browseTree)}
  </button>
);

/** ‹ 最近修改 above the file tree: shows the note list again. */
export const RecentlyModifiedEntry = (props: {
  readonly ref: Ref<HTMLButtonElement>;
  readonly onBack: () => void;
}) => (
  <button ref={props.ref} type="button" className="sidebar-entry" onClick={props.onBack}>
    <BackIcon />
    {t(sidebarMessages.recent)}
  </button>
);
