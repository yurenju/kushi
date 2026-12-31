import {
  type KeyboardEvent,
  memo,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type NoteGroup,
  type NoteGroupTitle,
  noteList,
  type NoteListFile,
} from "@kushi/core/core/note-list/index.ts";
import {
  folderOf,
  matchKey,
  nameOf,
  type NotePath,
  pathInside,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { isShortcut } from "../../editor/view/index.ts";
import { useCurrentFile, useOpenBeside } from "../panes/panes.tsx";
import { useNow } from "../shell/use-now.ts";
import { DropLabel, useDropTarget } from "./drop-import.tsx";
import { FilterChips } from "./filter-chips.tsx";
import type { LeftListPlace } from "./list-place.ts";
import { useNotePreview, useNotePreviews, useNoteThumbnail } from "./note-previews.ts";
import { useNoteRowActions } from "./note-row-actions.tsx";
import { useTitlesNow } from "./note-titles.ts";
import { NoteRowRename } from "./note-row-rename.tsx";
import { NoteWhere } from "./note-where.tsx";
import { useSaving } from "./saving-context.ts";
import { useShownPath } from "./moves.ts";
import { MovingMark } from "./moving-mark.tsx";
import { useVaultListing } from "./vault-listing.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { modifiedLabel } from "./note-time.ts";
import { nameOrder } from "./name-order.ts";
import { noteListMessages } from "./note-list.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** How many notes are listed at first, and how many more each time the list is scrolled to its end. */
const BATCH = 60;

/** What the list is made from until the vault is first listed. */
const NO_FILES: readonly NoteListFile[] = [];
const NO_FOLDERS: readonly NotePath[] = [];

const GROUP_TITLES: Readonly<Record<NoteGroupTitle, Message>> = noteListMessages;

/** The first `count` notes of `groups`, in their groups. */
const firstNotes = (groups: readonly NoteGroup[], count: number): readonly NoteGroup[] => {
  let left = count;
  return groups.flatMap((group) => {
    const notes = group.notes.slice(0, left);
    left -= notes.length;
    return notes.length === 0 ? [] : [{ ...group, notes }];
  });
};

/** Where the note at `path` is, as seen from the filter folder it is under. */
const placeIn = (path: NotePath, filterFolder: NotePath | undefined): string =>
  withoutNoteExtension(filterFolder === undefined ? path : pathInside(path, filterFolder));

/** The folder the note at `path` is in, as seen from the filter folder; undefined right in it. */
const folderFrom = (path: NotePath, filterFolder: NotePath | undefined): string | undefined => {
  const folder = folderOf(path);
  if (folder === undefined || folder === filterFolder) return undefined;
  return filterFolder === undefined ? folder : pathInside(folder, filterFolder);
};

/**
 * Where the note at `path` is, for its row, as seen from the filter folder;
 * undefined right in it. One shown by a title of its own, `ownTitle`, has its
 * file name after that, unless it is the same.
 */
const whereOf = (
  path: NotePath,
  filterFolder: NotePath | undefined,
  ownTitle: string | undefined,
): string | undefined => {
  const folder = folderFrom(path, filterFolder);
  const name = withoutNoteExtension(nameOf(path));
  if (ownTitle === undefined || matchKey(ownTitle) === matchKey(name)) return folder;
  return folder === undefined ? name : `${folder}/${name}`;
};

/** Follows whether the row `row` of the note at `path` is near the view; returns a function that stops. */
type FollowRow = (row: Element, path: NotePath) => () => void;

/**
 * Has the previews of the rows in view in `scroller`, or up to its height
 * away from it, read: a row's is there by the time it is scrolled to.
 */
const useNearRows = (scroller: RefObject<Element | null>): FollowRow => {
  const previews = useNotePreviews();
  const followed = useRef<{ observer: IntersectionObserver; paths: Map<Element, NotePath> }>(
    undefined,
  );
  return useCallback(
    (row, path) => {
      const making = () => {
        const paths = new Map<Element, NotePath>();
        const observer = new IntersectionObserver(
          (entries) => {
            for (const { target, isIntersecting } of entries) {
              const at = paths.get(target);
              if (at !== undefined) previews.setNear(at, isIntersecting);
            }
          },
          { root: scroller.current, rootMargin: "100% 0px" },
        );
        return { observer, paths };
      };
      const { observer, paths } = (followed.current ??= making());
      paths.set(row, path);
      observer.observe(row);
      return () => {
        observer.unobserve(row);
        paths.delete(row);
        previews.setNear(path, false);
      };
    },
    [previews, scroller],
  );
};

/** The second line of a row: the note's first line, blank until it is read. */
const PreviewLine = (props: { readonly path: NotePath }) => {
  const preview = useNotePreview(props.path);
  const missing =
    preview?._tag === "NotDownloaded"
      ? t(noteListMessages.notDownloaded)
      : preview !== undefined && preview.firstLine === undefined
        ? t(noteListMessages.noText)
        : undefined;
  return (
    <span className="note-list-preview" data-missing={missing === undefined ? undefined : ""}>
      {missing ?? (preview?._tag === "Read" ? preview.firstLine : undefined)}
    </span>
  );
};

/**
 * The thumbnail (縮圖) at the end of a row; nothing until there is one, and
 * for a note without. Decoration, which a screen reader does not say.
 */
const Thumbnail = (props: { readonly path: NotePath }) => {
  const url = useNoteThumbnail(props.path);
  if (url === undefined) return null;
  // Dragged on its own, an image is a file, which the list would offer to import.
  return <img className="note-list-thumbnail" src={url} alt="" draggable={false} />;
};

/** The lines of a row below its name, and its thumbnail. */
const RowRest = (props: {
  readonly path: NotePath;
  /** What the note is shown as (`useShownPath`), for its folder. */
  readonly shown: NotePath;
  /** The title of its own it is shown by; undefined for any other. */
  readonly ownTitle: string | undefined;
  readonly time: string | undefined;
  readonly filterFolder: NotePath | undefined;
}) => (
  <>
    <PreviewLine path={props.path} />
    <Thumbnail path={props.path} />
    <NoteWhere
      folder={whereOf(props.shown, props.filterFolder, props.ownTitle)}
      time={props.time}
    />
  </>
);

/** A note's row while it is renamed: `box` in place of its name, the rest as it was. */
const RenamedRow = (props: {
  readonly path: NotePath;
  readonly ownTitle: string | undefined;
  readonly time: string | undefined;
  readonly filterFolder: NotePath | undefined;
  readonly follow: FollowRow;
  readonly box: ReactNode;
}) => {
  const { path, follow } = props;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => (row.current === null ? undefined : follow(row.current, path)), [follow, path]);
  return (
    <div ref={row} className="note-list-row note-list-renamed">
      {props.box}
      <RowRest
        path={path}
        shown={path}
        ownTitle={props.ownTitle}
        time={props.time}
        filterFolder={props.filterFolder}
      />
    </div>
  );
};

/**
 * A note's row. Drawn again only when what it is given changes: a batch
 * added, or the focus moved, leaves the thousands already listed alone.
 */
const NoteRow = memo(function NoteRow(props: {
  readonly path: NotePath;
  /** What it is shown as: its path, but for a new name it is being given (`useShownPath`). */
  readonly shown: NotePath;
  /** Its title (筆記標題), said in place of its name. */
  readonly noteTitle: string | undefined;
  /** The same, when it is its own, not of the task whose main note (主筆記) it is. */
  readonly ownTitle: string | undefined;
  /** When it was last modified, in words: a new day or language draws the row again, nothing else does. */
  readonly time: string | undefined;
  readonly filterFolder: NotePath | undefined;
  readonly current: boolean;
  /** Whether a pane not in use has it open. */
  readonly openBeside: boolean;
  readonly tabStop: boolean;
  readonly follow: FollowRow;
}) {
  const { path, time, follow } = props;
  const row = useRef<HTMLAnchorElement>(null);
  useEffect(() => (row.current === null ? undefined : follow(row.current, path)), [follow, path]);
  return (
    <PaneLink
      ref={row}
      item={{ kind: "file", path }}
      className="note-list-row"
      data-note-path={path}
      title={placeIn(props.shown, props.filterFolder)}
      tabIndex={props.tabStop ? 0 : -1}
      aria-current={props.current ? "page" : undefined}
      data-open-beside={props.openBeside ? "" : undefined}
    >
      <span className="note-list-name">
        <span>{props.noteTitle ?? withoutNoteExtension(nameOf(props.shown))}</span>
        <MovingMark path={path} />
      </span>
      <RowRest
        path={path}
        shown={props.shown}
        ownTitle={props.ownTitle}
        time={time}
        filterFolder={props.filterFolder}
      />
    </PaneLink>
  );
});

/** At the end of the rows listed: calls `onReached` as it scrolls into view. */
const ListEnd = (props: { readonly onReached: () => void }) => {
  const end = useRef<HTMLDivElement>(null);
  const { onReached } = props;
  useEffect(() => {
    if (end.current === null) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onReached();
    });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [onReached]);
  return <div ref={end} className="note-list-end" />;
};

/**
 * The notes of the note list, in their groups. A click or Enter opens a
 * note, and a right-click, F2 and Delete do what they do in the file tree.
 * They are one Tab stop, moved in with ↑ ↓ Home End. Only a first
 * batch of rows is drawn; the next is added as the list is scrolled to its
 * end. Files dragged in from the computer are imported into the root.
 */
const Notes = (props: {
  readonly groups: readonly NoteGroup[];
  readonly filterFolder: NotePath | undefined;
  /** What to say in place of the notes, when there are none to show. */
  readonly status: string | undefined;
  /** What the notes scroll in. */
  readonly scroller: RefObject<Element | null>;
  readonly leftPlace: LeftListPlace | undefined;
}) => {
  const { filterFolder, scroller, leftPlace } = props;
  /** The groups as they were when the renaming in a row began: it is not to move, its box and what is typed made anew. */
  const [held, setHeld] = useState<readonly NoteGroup[] | undefined>(undefined);
  const groups = held ?? props.groups;
  const follow = useNearRows(scroller);
  const shownPath = useShownPath();
  const titles = useTitlesNow();
  const current = useCurrentFile();
  const openBeside = useOpenBeside();
  const paths = groups.flatMap((group) => group.notes.map((note) => note.path));
  const [count, setCount] = useState(() => leftPlace?.leftIn(filterFolder)?.count ?? BATCH);
  /** The row last focused: the Tab stop while it is listed. */
  const [active, setActive] = useState<NotePath | undefined>(undefined);
  const listed = paths.slice(0, count);
  const tabStop = [active, current].find((path) => path !== undefined && listed.includes(path));
  const idPrefix = useId();
  const navRef = useRef<HTMLElement>(null);
  /** The row that has the focus, or is to have it once it is listed. */
  const focused = useRef<NotePath | undefined>(undefined);

  /** The row to focus once it is listed, after what was done with the note at `from`; `beside` once that is gone without it. */
  const focusNext = useRef<{
    readonly from: NotePath;
    readonly to: NotePath | undefined;
    readonly beside: NotePath | undefined;
  }>(undefined);

  // It lists no folders: files dropped anywhere on it go to the root.
  const { dropAt, handlers } = useDropTarget();

  const focusRow = (path: NotePath | undefined) => {
    const row = Array.from(
      navRef.current?.querySelectorAll<HTMLElement>("[data-note-path]") ?? [],
    ).find((element) => element.dataset["notePath"] === path);
    row?.focus();
  };

  const actions = useNoteRowActions({
    focus: focusRow,
    focusOnceListed: (from, to) => {
      const index = paths.indexOf(from);
      focusNext.current = { from, to, beside: paths[index + 1] ?? paths[index - 1] };
    },
    cancel: () => {
      focusNext.current = undefined;
    },
  });

  const isRenaming = actions.renaming !== undefined;
  if (isRenaming !== (held !== undefined)) setHeld(isRenaming ? props.groups : undefined);

  // Unless the person has put the focus somewhere else meanwhile (the
  // editor, to go on typing), where it stays.
  const focusOnceDrawn = useEffectEvent(() => {
    const next = focusNext.current;
    if (next === undefined) {
      const path = focused.current;
      // Listed further down than the rows drawn so far, as a rename that made others newer leaves it.
      if (path !== undefined && !listed.includes(path) && paths.includes(path)) {
        setCount((shown) => shown + BATCH);
      }
      return;
    }
    const { activeElement } = document;
    const elsewhere = activeElement !== null && activeElement !== document.body;
    if (elsewhere && navRef.current?.contains(activeElement) !== true) {
      focusNext.current = undefined;
      return;
    }
    const isListed = next.to !== undefined && paths.includes(next.to);
    if (!isListed && paths.includes(next.from)) return;
    const row = isListed ? next.to : next.beside;
    // Moved past the rows drawn so far, it comes with the next of them.
    if (row !== undefined && !listed.includes(row) && paths.includes(row)) {
      setCount((shown) => shown + BATCH);
      return;
    }
    focusNext.current = undefined;
    focusRow(row);
  });
  useEffect(() => focusOnceDrawn());

  const putBack = useEffectEvent((element: Element) => {
    const left = leftPlace?.leftIn(filterFolder);
    if (left !== undefined) element.scrollTop = left.scrollTop;
  });
  const leave = useEffectEvent((element: Element) => {
    leftPlace?.leave(filterFolder, { count, scrollTop: element.scrollTop });
  });
  useLayoutEffect(() => {
    // Not `scroller`, whose ref is set only after the effects of what is in it.
    const element = navRef.current?.parentElement;
    if (element === null || element === undefined) return undefined;
    putBack(element);
    return () => leave(element);
  }, []);

  // A row that moves to another group is drawn anew, and one of the next
  // batch is not drawn yet: the focus goes to it once it is.
  useLayoutEffect(() => {
    if (focused.current === undefined) return;
    const { activeElement } = document;
    const elsewhere = activeElement !== null && activeElement !== document.body;
    if (elsewhere && navRef.current?.contains(activeElement) !== true) return;
    if (activeElement instanceof HTMLElement) {
      if (activeElement.dataset["notePath"] === focused.current) return;
    }
    focusRow(focused.current);
  });

  const onKeyDown = (event: KeyboardEvent) => {
    const { target } = event;
    if (!(target instanceof HTMLElement)) return;
    const index = listed.findIndex((path) => path === target.dataset["notePath"]);
    const path = listed[index];
    if (path === undefined) return;
    const shortcut = !actions.on
      ? undefined
      : isShortcut("renameEntry", event.nativeEvent)
        ? actions.startRenaming
        : isShortcut("deleteEntry", event.nativeEvent)
          ? actions.startDeleting
          : undefined;
    if (shortcut !== undefined) {
      event.preventDefault();
      shortcut(path);
      return;
    }
    const to: Record<string, number | undefined> = {
      ArrowDown: Math.min(index + 1, paths.length - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: listed.length - 1,
    };
    const next = to[event.key];
    if (next === undefined || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      return;
    }
    event.preventDefault();
    if (next < listed.length) {
      focusRow(paths[next]);
      return;
    }
    focused.current = paths[next];
    setCount((shown) => shown + BATCH);
  };

  const onContextMenu = (event: MouseEvent) => {
    const row =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-note-path]")
        : null;
    const path = listed.find((each) => each === row?.dataset["notePath"]);
    if (row !== null && path !== undefined) actions.openMenu(event, row, path);
  };

  /** The line of a row that says when its note was last modified. */
  const timeOf = (note: NoteGroup["notes"][number]) => note.time && modifiedLabel(note.time);

  return (
    <nav
      ref={navRef}
      className="note-list"
      aria-label={t(noteListMessages.label)}
      data-drop-target={dropAt === undefined ? undefined : ""}
      {...handlers}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
      onFocus={(event) => {
        const path = paths.find((each) => each === event.target.dataset["notePath"]);
        focused.current = path;
        setActive(path);
      }}
      onBlur={(event) => {
        // The window losing the focus leaves it on the row.
        if (document.activeElement !== event.target) focused.current = undefined;
      }}
    >
      {dropAt !== undefined && <DropLabel at={dropAt} />}
      {props.status !== undefined && <p className="note-list-status">{props.status}</p>}
      {firstNotes(groups, count).map((group, index) => (
        <section key={group.title} aria-labelledby={`${idPrefix}-${index}`}>
          <h2 id={`${idPrefix}-${index}`} className="note-list-heading">
            {t(GROUP_TITLES[group.title])}
          </h2>
          <ul className="note-list-rows">
            {group.notes.map((note) => (
              <li key={note.path}>
                {note.path === actions.renaming?.path ? (
                  <RenamedRow
                    path={note.path}
                    // Not while it is its file that is renamed: the box says that.
                    ownTitle={actions.renaming.title}
                    time={timeOf(note)}
                    filterFolder={filterFolder}
                    follow={follow}
                    box={
                      <NoteRowRename
                        path={note.path}
                        isMainNote={titles.isMainNote(note.path)}
                        title={actions.renaming.title}
                        onEnd={actions.endRenaming}
                      />
                    }
                  />
                ) : (
                  <NoteRow
                    path={note.path}
                    shown={shownPath(note.path)}
                    noteTitle={titles.of(note.path)}
                    ownTitle={titles.own(note.path)}
                    time={timeOf(note)}
                    filterFolder={filterFolder}
                    current={note.path === current}
                    openBeside={openBeside.has(note.path)}
                    tabStop={note.path === (tabStop ?? listed[0])}
                    follow={follow}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {/* Made again for each batch: when that one does not fill the sidebar either, the next follows. */}
      {count < paths.length && (
        <ListEnd key={count} onReached={() => setCount((shown) => shown + BATCH)} />
      )}
      {actions.overlays}
    </nav>
  );
};

/**
 * The note list (筆記清單) in the sidebar: the notes under the filter folder,
 * last modified first, in groups by when that was. The filter chips that
 * choose the folder and the count of notes stay above it as it scrolls.
 */
export const NoteList = (props: {
  /** The filter folder (篩選目錄); undefined for the whole vault. */
  readonly filterFolder: NotePath | undefined;
  readonly onFilter: (folder: NotePath | undefined) => void;
  /** Keeps where the list is as it is taken away, and has it start there when made again. */
  readonly leftPlace?: LeftListPlace | undefined;
}) => {
  const { filterFolder } = props;
  const listing = useVaultListing();
  const { clock } = useSaving();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const folders = useSyncExternalStore(listing.subscribeNoteListFiles, listing.folders);
  const failed = useSyncExternalStore(listing.subscribeNoteListFiles, listing.failed);
  const now = useNow(clock, files);
  const scroller = useRef<HTMLDivElement>(null);
  const { groups, count, path, subfolders } = useMemo(
    () =>
      noteList({
        files: files ?? NO_FILES,
        folders: folders ?? NO_FOLDERS,
        filterFolder,
        now,
        compare: nameOrder(),
      }),
    [files, folders, filterFolder, now],
  );
  const statusOf = (): string | undefined => {
    if (files === undefined)
      return t(failed ? noteListMessages.cannotList : noteListMessages.listing);
    if (count > 0) return undefined;
    return t(filterFolder === undefined ? noteListMessages.none : noteListMessages.noneHere);
  };
  return (
    <>
      <div className="note-list-head">
        <FilterChips
          path={path}
          subfolders={subfolders}
          count={files === undefined ? undefined : count}
          onFilter={props.onFilter}
        />
      </div>
      {/* Made again for each filter folder, so that it starts at the top with its first batch. */}
      <div key={filterFolder ?? ""} ref={scroller} className="sidebar-body">
        <Notes
          groups={groups}
          filterFolder={filterFolder}
          status={statusOf()}
          scroller={scroller}
          leftPlace={props.leftPlace}
        />
      </div>
    </>
  );
};
