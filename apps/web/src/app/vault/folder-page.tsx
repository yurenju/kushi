import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  canOpen,
  childPath,
  entriesIn,
  folderAt,
  folderOf,
  nameOf,
  type NotePath,
  type VaultEntry,
} from "@kushi/core/core/vault/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { ChevronRightIcon, FolderIcon } from "../icons.tsx";
import { focusOnPage, rowTo, useHeadingFocus } from "../shell/page-focus.ts";
import { useOfferPageMenu } from "../shell/page-menu.ts";
import { DeleteDialog } from "./delete-dialog.tsx";
import { aboutFolder, type DeleteQuestion } from "./delete-question.ts";
import { useDeleteEntry, useTrash } from "./deleting.ts";
import { LinkedTaskButton } from "../tasks/linked-task-button.tsx";
import { type LinkedTask, useLinkedTaskOf } from "../tasks/linked-tasks.ts";
import { FileName } from "./file-name.tsx";
import { menuGroups } from "./menu-items.ts";
import { MoveEntryDialog } from "./move-dialog.tsx";
import { useMoveEntry } from "./moving.ts";
import { useNewFolder } from "./new-folder.ts";
import { renamingOffInMenu, useWhyRenamingOff } from "./remote-status.ts";
import { RenameBox } from "./rename-box.tsx";
import { spacedPath } from "./spaced-path.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { noteListMessages } from "./note-list.messages.ts";
import { folderMessages } from "./folder.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { fileNameMessages } from "./file-names.messages.ts";

/** Says, in the page's heading, that the folder the address names is not in the vault. */
export const FolderGone = () => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="main-hint">
      <h1 ref={heading}>{t(folderMessages.gone)}</h1>
    </div>
  );
};

/** The folder page's heading, in the middle of the top bar. Another folder needs a new key. */
export const FolderPageTitle = (props: { readonly name: string }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <h1 ref={heading} className="folder-page-title">
      {props.name}
    </h1>
  );
};

/**
 * One thing in the folder: a folder goes down to its page, a note opens,
 * another file is only listed. A folder a task is linked to has the task's box
 * after its name, beside the link, which takes the rest of the row.
 */
const Row = (props: { readonly entry: VaultEntry; readonly linked: LinkedTask | undefined }) => {
  const { path, name, kind } = props.entry;
  if (props.linked !== undefined) {
    return (
      <div className="folder-page-row">
        <FolderIcon />
        <PaneLink
          item={{ kind: "folder", path }}
          className="folder-page-name folder-page-linked"
          data-entry-path={path}
          aria-label={t(folderMessages.folderNamed, { name })}
        >
          {name}
        </PaneLink>
        <LinkedTaskButton linked={props.linked} />
        <ChevronRightIcon />
      </div>
    );
  }
  if (kind === "folder") {
    return (
      <PaneLink
        item={{ kind: "folder", path }}
        className="folder-page-row"
        data-entry-path={path}
        aria-label={t(folderMessages.folderNamed, { name })}
      >
        <FolderIcon />
        <span className="folder-page-name">{name}</span>
        <ChevronRightIcon />
      </PaneLink>
    );
  }
  if (canOpen(path)) {
    return (
      <PaneLink item={{ kind: "file", path }} className="folder-page-row" data-entry-path={path}>
        <span className="folder-page-name">
          <FileName name={name} />
        </span>
      </PaneLink>
    );
  }
  return (
    <span className="folder-page-row folder-page-other">
      <span className="folder-page-name">
        <FileName name={name} />
      </span>
    </span>
  );
};

/** Where the person was before the folder page shown, kept by the shell from one page to the next. */
export type FolderTrail = {
  /** The note or the folder of the page last left; undefined for any other page. */
  last: NotePath | undefined;
  /** How far down each folder's page was scrolled when it was left; the root's under "". */
  readonly scrolled: Map<string, number>;
};

/** What the page lists until the vault is first listed. */
const NOTHING_LISTED: readonly VaultEntry[] = [];

/**
 * The folder page (目錄頁, MobileShell in docs/design-system.md) of the
 * phone layout: what is right in `folder`, its folders and then its files in
 * the file tree's order. Its heading is in the top bar
 * (`FolderPageTitle`); renaming, a new folder's name, 搬移到… and 刪除 are
 * here, and in 更多 (`PhoneBar`), with the items of its row's menu in the file
 * tree, those of the blank space for the root. Back from something in it, it is where it was
 * scrolled to, with the focus on that row. Another folder needs a new key.
 */
export const FolderPage = (props: {
  /** The folder shown; undefined for the root. */
  readonly folder: NotePath | undefined;
  readonly trail: RefObject<FolderTrail>;
  readonly onNewNote: () => void;
  /** The folder was moved or renamed; called before the vault is listed again. */
  readonly onMoved: (from: NotePath, to: NotePath) => void;
  /** The folder `path` was deleted, or found gone; called before the vault is listed again. */
  readonly onDeleted: (path: NotePath) => void;
  /** 更多, which gets the focus back from what it started. */
  readonly menuButton: RefObject<HTMLButtonElement | null>;
}) => {
  const { folder, trail, menuButton } = props;
  const vault = useVault();
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree);
  const failed = useSyncExternalStore(listing.subscribeNoteListFiles, listing.failed);
  const entries = entriesIn(tree ?? NOTHING_LISTED, folder);
  const moveEntry = useMoveEntry();
  const makeFolder = useNewFolder();
  const deleteEntry = useDeleteEntry();
  const trash = useTrash();
  const linkedTaskOf = useLinkedTaskOf();
  /** What is being named, in a box on the page. */
  const [naming, setNaming] = useState<"folder" | "newFolder" | undefined>(undefined);
  const [moving, setMoving] = useState<NotePath | undefined>(undefined);
  const [question, setQuestion] = useState<DeleteQuestion | undefined>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  /** The new folder's row, to focus once it is listed. */
  const focusNext = useRef<NotePath | undefined>(undefined);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null) return undefined;
    const { last, scrolled } = trail.current;
    const key = folder ?? "";
    const from = last === undefined ? undefined : rowTo(element, last);
    if (from !== undefined) {
      element.scrollTop = scrolled.get(key) ?? 0;
      from.scrollIntoView({ block: "nearest" });
      focusOnPage(from);
    }
    return () => void scrolled.set(key, element.scrollTop);
  }, [folder, trail]);

  useEffect(() => {
    if (focusNext.current === undefined || scroller.current === null) return;
    const row = rowTo(scroller.current, focusNext.current);
    if (row === undefined) return;
    focusNext.current = undefined;
    row.focus();
  });

  const focusMenu = () => menuButton.current?.focus({ preventScroll: true });

  // A new folder's box is first in the list.
  useLayoutEffect(() => {
    if (naming === "newFolder") scroller.current?.scrollTo({ top: 0 });
  }, [naming]);

  const off = renamingOffInMenu(useWhyRenamingOff()(folder));
  const groups = menuGroups(
    folder === undefined ? { kind: "root" } : { kind: "folder", path: folder },
    {
      newNote: props.onNewNote,
      newCanvas: undefined,
      newFolder: () => setNaming("newFolder"),
      rename: () => setNaming("folder"),
      move: () => setMoving(folder),
      deleteEntry: () => {
        const listed = folder === undefined ? undefined : folderAt(tree ?? [], folder);
        if (listed !== undefined) setQuestion(aboutFolder(listed));
      },
      // It is a folder.
      convert: undefined,
      renamingOff: off,
    },
  );
  useOfferPageMenu({
    title: folder === undefined ? vault.name : nameOf(folder),
    groups: groups.map((group) => group.map((item) => ({ ...item, run: item.choose }))),
  });

  const endRenaming = (from: NotePath, name: string | undefined, refocus: boolean) => {
    setNaming(undefined);
    if (refocus) focusMenu();
    const to = name === undefined ? from : childPath(folderOf(from), name);
    if (to !== from) void moveEntry(from, to, () => props.onMoved(from, to));
  };

  /** Resolves to false when the name was taken outside Kushi meanwhile: the box stays (`RenameBox`). */
  const endNewFolder = async (name: string | undefined, refocus: boolean): Promise<boolean> => {
    if (name === undefined) {
      setNaming(undefined);
      if (refocus) focusMenu();
      return true;
    }
    const path = childPath(folder, name);
    const made = await makeFolder(path);
    if (made !== "taken") setNaming(undefined);
    if (made === "made") focusNext.current = path;
    if (made === "notMade" && refocus) focusMenu();
    await listing.list();
    return made !== "taken";
  };

  const endDeleting = (confirmed: boolean) => {
    setQuestion(undefined);
    focusMenu();
    if (!confirmed || folder === undefined) return;
    void deleteEntry(trash, { kind: "folder", path: folder }, () => props.onDeleted(folder));
  };

  const known =
    tree !== undefined &&
    (folder === undefined || !listing.provisional() || folderAt(tree, folder) !== undefined);
  const status = !known
    ? failed
      ? t(noteListMessages.cannotList)
      : t(noteListMessages.listing)
    : entries.length === 0 && naming !== "newFolder"
      ? t(folderMessages.empty)
      : undefined;
  return (
    <div className="phone-page folder-page">
      <div ref={scroller} className="sidebar-body">
        {naming === "folder" && folder !== undefined ? (
          <div className="folder-page-naming">
            <RenameBox
              name={nameOf(folder)}
              wholeName
              others={entriesIn(tree ?? NOTHING_LISTED, folderOf(folder))
                .map((entry) => entry.name)
                .filter((name) => name !== nameOf(folder))}
              style={{}}
              onEnd={(name, refocus) => endRenaming(folder, name, refocus)}
            />
          </div>
        ) : (
          folder !== undefined && (
            <p className="folder-page-path">{`${vault.name} / ${spacedPath(folder)}`}</p>
          )
        )}
        <nav aria-label={t(folderMessages.contents)}>
          {/* The role is said again for Safari, which drops it from a list drawn without bullets. */}
          <ul role="list" className="folder-page-rows">
            {naming === "newFolder" && (
              <li className="folder-page-naming">
                <RenameBox
                  name={t(fileNameMessages.folder)}
                  wholeName
                  naming="new"
                  others={entries.map((entry) => entry.name)}
                  style={{}}
                  onEnd={endNewFolder}
                />
              </li>
            )}
            {entries.map((entry) => (
              <li key={entry.path}>
                <Row
                  entry={entry}
                  linked={entry.kind === "folder" ? linkedTaskOf(entry.path) : undefined}
                />
              </li>
            ))}
          </ul>
        </nav>
        {status !== undefined && <p className="note-list-status">{status}</p>}
      </div>
      <MoveEntryDialog
        moving={moving}
        onEnd={() => setMoving(undefined)}
        onMoved={props.onMoved}
        onClose={focusMenu}
      />
      {question !== undefined && (
        <DeleteDialog
          question={question}
          explanation={trash.explanation}
          onDelete={() => endDeleting(true)}
          onCancel={() => endDeleting(false)}
        />
      )}
    </div>
  );
};
