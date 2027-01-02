import {
  type FocusEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  foldersAbove,
  folderOf,
  isInDotEntry,
  nameOf,
  type NotePath,
  parseNotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dragsFile } from "../canvas/drags-file.ts";
import { ChevronDownIcon } from "../icons.tsx";
import { settingsMessages } from "../settings/settings.messages.ts";
import { usePaneScroll } from "../panes/pane-scroll.ts";
import { dayOf, fileOf, usePaneItem } from "../panes/panes.tsx";
import { PaneLink } from "../panes/pane-link.tsx";
import { trashedShownIn } from "../panes/trash-item.ts";
import { useTrashState } from "../trash/trash-sessions.ts";
import { useMainNoteOf } from "../tasks/main-note.ts";
import { useDailyNotePlace } from "../vault/daily-note-place.ts";
import { spacedPath } from "../vault/spaced-path.ts";
import { useTitleOf } from "../vault/note-titles.ts";
import { useShownPath } from "../vault/moves.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { BottomSheet } from "./bottom-sheet.tsx";
import { FolderMenu } from "./folder-menu.tsx";
import { useMenuButton } from "./use-menu-button.ts";
import { useSheetButton } from "./use-sheet-button.ts";
import { breadcrumbMessages } from "./breadcrumb.messages.ts";

/**
 * A folder in the breadcrumb: a button and the menu it opens, with what is
 * in the folder, a Bottom Sheet in the phone layout. A folder no longer in
 * the vault opens none, and closes the one open.
 */
const BreadcrumbFolder = (props: {
  readonly folder: NotePath;
  /** The note open now. */
  readonly current: NotePath;
  readonly onBrowse: (folder: NotePath) => void;
  /** What the button shows; the folder's name when left out. */
  readonly children?: ReactNode;
}) => {
  const name = nameOf(useShownPath()(props.folder));
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribeNoteListFiles, listing.folders);
  const gone = folders !== undefined && !folders.includes(props.folder);
  const { open, close, buttonProps, menuProps } = useMenuButton({ canOpen: !gone });
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton();
  const closeSheet = sheetProps.onClose;
  useLayoutEffect(() => {
    if (!gone || !(open || sheetOpen)) return;
    close();
    closeSheet();
    // The item that had the focus is gone with the folder.
    if (document.activeElement === document.body) button.current?.focus();
  });
  /** What is in the folder; `closeMenu` closes what it is shown in, the focus back on the button. */
  const menu = (closeMenu: () => void) => (
    <FolderMenu
      folder={props.folder}
      current={props.current}
      inSheet={inSheet}
      onChoose={closeMenu}
      onBrowse={(folder) => {
        // Closing gives the focus back to the button, so it comes first.
        closeMenu();
        props.onBrowse(folder);
      }}
    />
  );
  return (
    <>
      <button
        ref={button}
        type="button"
        className="breadcrumb-folder"
        aria-label={t(breadcrumbMessages.openMenu, { folder: name })}
        {...(inSheet ? sheetButtonProps : buttonProps)}
      >
        {props.children ?? name}
      </button>
      {/* The empty title, or the breadcrumb's own would show over the menu. */}
      {inSheet ? (
        <span title="">
          {sheetOpen && !gone && (
            <BottomSheet {...sheetProps} label={t(breadcrumbMessages.menu, { folder: name })}>
              {menu}
            </BottomSheet>
          )}
        </span>
      ) : (
        <div {...menuProps} className="menu folder-menu" title="">
          {open && menu(close)}
        </div>
      )}
    </>
  );
};

/**
 * The folder above `to` in the place `folder` had above `from`, counted from
 * the note up, as a folder moved takes along what is below it; the outermost
 * when `to` has no folder that far up. Undefined for a note at the root.
 */
const inPlaceOf = (folder: NotePath, from: NotePath, to: NotePath): NotePath | undefined => {
  const before = foldersAbove(from);
  const after = foldersAbove(to);
  return after.at(before.indexOf(folder) - before.length) ?? after[0];
};

/** The folders above the note at `path`, each a button unless in a dot folder, then its title or its name. */
const PathToNote = (props: {
  readonly path: NotePath;
  readonly nameGone: boolean;
  /** Only the folders: a main note (主筆記) is its folder's, and shows its task's title. */
  readonly foldersOnly: boolean;
  readonly onBrowse: (folder: NotePath) => void;
}) => {
  const { path, foldersOnly } = props;
  const title = useTitleOf(path);
  const shownPath = useShownPath();
  const list = useRef<HTMLOListElement>(null);
  /** The folder with the focus on it or in its menu, or that had it when it was taken away. */
  const focused = useRef<NotePath | undefined>(undefined);
  const drawn = useRef(path);
  // A folder above the note renamed or moved in Kushi: its button and menu
  // are made again for the new path, which leaves the focus on the page's body.
  useLayoutEffect(() => {
    const from = drawn.current;
    drawn.current = path;
    const had = focused.current;
    const folders = foldersAbove(path);
    if (had === undefined || from === path || folders.includes(had)) return;
    focused.current = undefined;
    // Moving a folder leaves the note's name as it was; with another, another note was opened.
    if (nameOf(from) !== nameOf(path) || document.activeElement !== document.body) return;
    const next = inPlaceOf(had, from, path);
    if (next === undefined) return;
    list.current?.children[folders.indexOf(next)]?.querySelector("button")?.focus();
  }, [path]);
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    const { currentTarget, relatedTarget, target } = event;
    // The window losing the focus leaves it on the folder; a menu opened from one is in the path too.
    if (document.activeElement === target || currentTarget.contains(relatedTarget)) return;
    focused.current = undefined;
    // Tabbing to a folder cut off scrolls it into view; now the path starts at its start again.
    currentTarget.scrollLeft = 0;
  };
  return (
    // The role is said again for Safari, which drops it from a list drawn without bullets.
    <ol
      ref={list}
      role="list"
      className="breadcrumb-path"
      data-note-name={props.nameGone || foldersOnly ? "shown" : "screen-reader-only"}
      title={shownPath(path)}
      onBlur={onBlur}
    >
      {foldersAbove(path).map((folder, index, all) => (
        <li
          key={folder}
          onFocus={() => {
            focused.current = folder;
          }}
        >
          {isInDotEntry(folder) ? (
            // Never listed, so a menu would have nothing to show.
            <span className="breadcrumb-dot-folder">{nameOf(folder)}</span>
          ) : (
            <BreadcrumbFolder folder={folder} current={path} onBrowse={props.onBrowse} />
          )}
          {!(foldersOnly && index === all.length - 1) && (
            <span className="breadcrumb-separator" aria-hidden="true">
              {" / "}
            </span>
          )}
        </li>
      ))}
      {!foldersOnly && (
        <li aria-current="page">
          <span className="breadcrumb-name" {...dragsFile(path)}>
            {title ?? withoutNoteExtension(nameOf(shownPath(path)))}
          </span>
        </li>
      )}
    </ol>
  );
};

/** The folder the daily note of a day with none yet would be in, and the day: only text, for what is not there. */
const PathToDay = (props: { readonly day: Day; readonly nameGone: boolean }) => {
  const { day, nameGone } = props;
  const place = useDailyNotePlace(day);
  const folder = place._tag === "NotMade" ? folderOf(place.path) : undefined;
  return (
    <p className="breadcrumb">
      {[...(folder === undefined ? [] : [spacedPath(folder)]), ...(nameGone ? [day] : [])].join(
        " / ",
      )}
    </p>
  );
};

/** 垃圾桶 and, after it, the deleted file looked at there (`id`), once its name is known: 垃圾桶 is then a link back to the list. */
const PathInTrash = (props: { readonly id: string | undefined }) => {
  const file = useTrashState()?.files?.find(({ id }) => id === props.id);
  const trash = t(breadcrumbMessages.trash);
  if (props.id === undefined) return <p className="breadcrumb">{trash}</p>;
  return (
    <nav className="breadcrumb" aria-label={t(breadcrumbMessages.label)}>
      <ol role="list" className="breadcrumb-path">
        <li>
          <PaneLink item={{ kind: "trash" }} className="breadcrumb-folder">
            {trash}
          </PaneLink>
        </li>
        {file !== undefined && (
          <li aria-current="page">
            <span className="breadcrumb-separator" aria-hidden="true">
              {" / "}
            </span>
            <span className="breadcrumb-name">{withoutNoteExtension(nameOf(file.path))}</span>
          </li>
        )}
      </ol>
    </nav>
  );
};

/** Where the note at `path` is, a link back to it, and after it 修改紀錄, which is open of it. */
const PathToHistory = (props: {
  readonly path: NotePath;
  readonly onBrowse: (folder: NotePath) => void;
}) => {
  const { path } = props;
  const title = useTitleOf(path);
  const shownPath = useShownPath();
  const separator = (
    <span className="breadcrumb-separator" aria-hidden="true">
      {" / "}
    </span>
  );
  return (
    <nav className="breadcrumb" aria-label={t(breadcrumbMessages.label)}>
      <ol role="list" className="breadcrumb-path" title={shownPath(path)}>
        {foldersAbove(path).map((folder) => (
          <li key={folder}>
            {isInDotEntry(folder) ? (
              <span className="breadcrumb-dot-folder">{nameOf(folder)}</span>
            ) : (
              <BreadcrumbFolder folder={folder} current={path} onBrowse={props.onBrowse} />
            )}
            {separator}
          </li>
        ))}
        <li>
          <PaneLink item={{ kind: "file", path }} className="breadcrumb-folder">
            {title ?? withoutNoteExtension(nameOf(shownPath(path)))}
          </PaneLink>
        </li>
        <li aria-current="page">
          {separator}
          <span className="breadcrumb-name">{t(breadcrumbMessages.history)}</span>
        </li>
      </ol>
    </nav>
  );
};

/**
 * The folder the open note is in, in the middle of the note page's top bar
 * (MobileShell in docs/design-system.md): one button with its whole path,
 * cut from the outermost folder, for the same menu the breadcrumb's folders
 * open. The note's own name is right below, so it is not said here. For a
 * note at the root, and any other page, the vault's name; on the task page
 * 任務, in the trash 垃圾桶, in the change history 修改紀錄, on a week 一週, on a month 一個月 and on the settings page 設定, which the page's heading says to a screen reader.
 */
export const NotePlace = (props: { readonly onBrowse: (folder: NotePath) => void }) => {
  const vault = useVault();
  const shownPath = useShownPath();
  const item = usePaneItem();
  const path = fileOf(item);
  const day = dayOf(item);
  const folder = path === undefined ? undefined : folderOf(path);
  if (
    item.kind === "week" ||
    item.kind === "month" ||
    item.kind === "tasks" ||
    item.kind === "trash" ||
    item.kind === "history" ||
    item.kind === "settings"
  ) {
    return (
      <p className="folder-page-title" aria-hidden="true">
        {t(item.kind === "settings" ? settingsMessages.title : breadcrumbMessages[item.kind])}
      </p>
    );
  }
  if (day !== undefined) {
    return (
      <p className="folder-page-title" aria-hidden="true">
        {day}
      </p>
    );
  }
  if (path === undefined || folder === undefined) return <p className="note-place">{vault.name}</p>;
  const shownFolder = shownPath(folder);
  const above = folderOf(shownFolder);
  const shown = (
    <>
      {above !== undefined && <span className="note-place-above">{spacedPath(above)}</span>}
      {above !== undefined && <span className="note-place-separator">{" / "}</span>}
      <span className="note-place-folder">{nameOf(shownFolder)}</span>
    </>
  );
  // Never listed, so a menu would have nothing to show.
  if (isInDotEntry(folder)) return <p className="note-place">{shown}</p>;
  return (
    <div className="note-place">
      <BreadcrumbFolder key={folder} folder={folder} current={path} onBrowse={props.onBrowse}>
        {shown}
        <ChevronDownIcon />
      </BreadcrumbFolder>
    </div>
  );
};

/**
 * Where the note open in the pane is (AppShell in docs/design-system.md): its folders,
 * each a button for a menu of what is in it (only text in a dot folder, which
 * is never listed), then its title or its name, which is only text, drawn only once the
 * page no longer shows it, but always said to a screen reader; for a main
 * note (主筆記) only the folders. Before a note is
 * picked, or at a folder's address, the vault's name; for a day with no
 * daily note yet, where it would be; on the activity
 * log, 活動紀錄, in the change history of a note, the same as for the note and then 修改紀錄, on a week, 一週, on a month, 一個月, on the task page, 任務, and on the settings page, 設定.
 */
export const Breadcrumb = (props: {
  /** The rest of what is in a folder is wanted: shows it in the file tree. */
  readonly onBrowse: (folder: NotePath) => void;
}) => {
  const vault = useVault();
  const item = usePaneItem();
  const { nameGone } = usePaneScroll();
  const path = fileOf(item);
  const day = dayOf(item);
  const isMainNote = useMainNoteOf(path)._tag === "Of";
  if (item.kind === "activity")
    return <p className="breadcrumb">{t(breadcrumbMessages.activity)}</p>;
  if (item.kind === "history") {
    const of = parseNotePath(item.path);
    return of._tag === "Ok" ? (
      <PathToHistory path={of.value} onBrowse={props.onBrowse} />
    ) : (
      <p className="breadcrumb">{t(breadcrumbMessages.history)}</p>
    );
  }
  if (item.kind === "trash") return <PathInTrash id={trashedShownIn(item)} />;
  if (item.kind === "week" || item.kind === "month" || item.kind === "tasks")
    return <p className="breadcrumb">{t(breadcrumbMessages[item.kind])}</p>;
  if (item.kind === "settings") return <p className="breadcrumb">{t(settingsMessages.title)}</p>;
  if (day !== undefined) return <PathToDay day={day} nameGone={nameGone} />;
  if (path === undefined) return <p className="breadcrumb">{vault.name}</p>;
  return (
    <nav className="breadcrumb" aria-label={t(breadcrumbMessages.label)}>
      <PathToNote
        path={path}
        nameGone={nameGone}
        foldersOnly={isMainNote}
        onBrowse={props.onBrowse}
      />
    </nav>
  );
};
