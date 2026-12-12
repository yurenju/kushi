import { Link, useParams } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { isNote, type Vault, type VaultEntry, visibleTree } from "../../core/vault/index.ts";
import { match } from "../../lib/result/index.ts";
import { loadExpandedFolders, storeExpandedFolders } from "./expanded-folders.ts";
import { useTreeListing } from "./tree-listing.ts";
import { useVault } from "./vault-context.ts";

/** Whether `path` is listed anywhere in `entries`. */
const isListed = (entries: readonly VaultEntry[], path: string): boolean =>
  entries.some(
    (entry) => entry.path === path || (entry.kind === "folder" && isListed(entry.children, path)),
  );

/** Every folder above `path`, outermost first: `a/b/c.md` → `a`, `a/b`. */
const foldersAbove = (path: string): string[] =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, index, segments) => segments.slice(0, index + 1).join("/"));

/** A row on screen: an entry whose folders above are all open. */
type Row = {
  readonly entry: VaultEntry;
  /** The folder it is in; undefined at the top. */
  readonly parent: string | undefined;
};

/** The rows on screen, top to bottom. */
const visibleRows = (
  entries: readonly VaultEntry[],
  expanded: ReadonlySet<string>,
  parent?: string,
): Row[] =>
  entries.flatMap((entry) => [
    { entry, parent },
    ...(entry.kind === "folder" && expanded.has(entry.path)
      ? visibleRows(entry.children, expanded, entry.path)
      : []),
  ]);

/** Rows the keyboard can reach: folders and notes, not other files. */
const canFocus = (entry: VaultEntry): boolean => entry.kind === "folder" || isNote(entry.path);

/** `日記.md` → `日記` and `.md`; a name with no extension, or a dot file, stays whole. */
const splitExtension = (name: string): readonly [string, string] => {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? [name, ""] : [name.slice(0, dot), name.slice(dot)];
};

const FileName = (props: { readonly name: string }) => {
  const [base, extension] = splitExtension(props.name);
  return (
    <>
      {base}
      {extension !== "" && <span className="file-tree-ext">{extension}</span>}
    </>
  );
};

/** Each level indents by 1.25em (FileTree in docs/design-system.md). */
const indent = (depth: number) => ({
  paddingInlineStart: `calc(var(--space-2) + ${depth * 1.25}em)`,
});

type LevelProps = {
  readonly entries: readonly VaultEntry[];
  readonly depth: number;
  readonly current: string | undefined;
  readonly expanded: ReadonlySet<string>;
  /** The one row in the Tab order (roving tabindex). */
  readonly tabStop: string | undefined;
  readonly toggle: (path: string) => void;
  /** Gives each folder's group of rows an id, for `aria-owns`. */
  readonly groupId: (path: string) => string;
};

const Entries = (props: LevelProps) =>
  props.entries.map((entry) => {
    const shared = {
      "data-entry-path": entry.path,
      "aria-level": props.depth + 1,
      title: entry.name,
      style: indent(props.depth),
    };
    const tabIndex = entry.path === props.tabStop ? 0 : -1;
    if (entry.kind === "folder") {
      const open = props.expanded.has(entry.path);
      return (
        <li key={entry.path} role="none">
          <span
            {...shared}
            role="treeitem"
            className="file-tree-row"
            tabIndex={tabIndex}
            aria-expanded={open}
            aria-owns={open ? props.groupId(entry.path) : undefined}
            onClick={() => props.toggle(entry.path)}
          >
            {entry.name}
          </span>
          {open && (
            <ul role="group" id={props.groupId(entry.path)} className="file-tree-level">
              <Entries {...props} entries={entry.children} depth={props.depth + 1} />
            </ul>
          )}
        </li>
      );
    }
    return (
      <li key={entry.path} role="none">
        {isNote(entry.path) ? (
          <Link
            {...shared}
            to="/n/$"
            params={{ _splat: entry.path }}
            role="treeitem"
            className="file-tree-row"
            tabIndex={tabIndex}
            aria-current={entry.path === props.current ? "page" : undefined}
          >
            <FileName name={entry.name} />
          </Link>
        ) : (
          // Listed so the tree shows the whole vault, but it cannot be opened
          // yet: out of the Tab order and passed over by the arrow keys.
          <span {...shared} role="treeitem" aria-disabled className="file-tree-row file-tree-other">
            <FileName name={entry.name} />
          </span>
        )}
      </li>
    );
  });

/** The folders open in a vault, and the note whose folders were last opened for it. */
type Opened = {
  readonly vault: Vault;
  readonly folders: ReadonlySet<string>;
  readonly revealed: string | undefined;
};

/**
 * The file tree (目錄樹) in the sidebar, an ARIA tree: folders open and close
 * on click or with the arrow keys and are remembered for each vault; notes
 * open on click or Enter; other files are only listed. It is listed again
 * whenever the window gets focus back.
 */
export const FileTree = () => {
  const vault = useVault();
  const listing = useTreeListing();
  const { _splat: current } = useParams({ strict: false });
  const [entries, setEntries] = useState<readonly VaultEntry[]>([]);
  const [active, setActive] = useState<string | undefined>(undefined);
  const [opened, setOpened] = useState<Opened>(() => ({
    vault,
    folders: loadExpandedFolders(vault.name),
    revealed: undefined,
  }));
  if (opened.vault !== vault) {
    setOpened({ vault, folders: loadExpandedFolders(vault.name), revealed: undefined });
  }
  // Opening a note, from the tree or an address, opens the folders above it,
  // once: closing one of them afterwards keeps it closed.
  if (
    current !== undefined &&
    current !== opened.revealed &&
    isNote(current) &&
    isListed(entries, current)
  ) {
    setOpened({
      ...opened,
      folders: new Set([...opened.folders, ...foldersAbove(current)]),
      revealed: current,
    });
  }
  const expanded = opened.folders;
  const treeRef = useRef<HTMLUListElement>(null);
  const idPrefix = useId();

  // Listed when the vault opens, when Kushi adds a file, and again whenever
  // the window gets focus back, so files added or deleted outside Kushi show up.
  useEffect(() => {
    let live = true;
    const list = () =>
      void vault.listTree().then((listed) => {
        if (!live) return;
        match(listed, {
          Ok: ({ value }) => setEntries(visibleTree(value)),
          // Nothing to list now; the tree stays as it was.
          Err: () => undefined,
        });
      });
    list();
    addEventListener("focus", list);
    const stopListening = listing.onRelist(list);
    return () => {
      live = false;
      removeEventListener("focus", list);
      stopListening();
    };
  }, [vault, listing]);

  useEffect(() => {
    storeExpandedFolders(opened.vault.name, opened.folders);
  }, [opened.vault, opened.folders]);

  const toggle = (path: string) =>
    setOpened((state) => {
      const folders = new Set(state.folders);
      if (!folders.delete(path)) folders.add(path);
      return { ...state, folders };
    });

  const rows = visibleRows(entries, expanded).filter((row) => canFocus(row.entry));
  const onScreen = (path: string | undefined) => rows.find((row) => row.entry.path === path);
  const tabStop = (onScreen(active) ?? onScreen(current) ?? rows[0])?.entry.path;

  const focusRow = (path: string | undefined) => {
    const target = Array.from(
      treeRef.current?.querySelectorAll<HTMLElement>("[data-entry-path]") ?? [],
    ).find((element) => element.dataset["entryPath"] === path);
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  };

  // The keys of the ARIA tree pattern; Enter on a note is the link's own.
  const onKeyDown = (event: KeyboardEvent) => {
    const { target } = event;
    if (!(target instanceof HTMLElement)) return;
    const focused = target.dataset["entryPath"];
    const index = rows.findIndex((row) => row.entry.path === focused);
    const here = rows[index];
    if (here === undefined) return;
    const { entry } = here;
    const isOpenFolder = entry.kind === "folder" && expanded.has(entry.path);
    const keys: Record<string, (() => void) | undefined> = {
      ArrowDown: () => focusRow(rows[index + 1]?.entry.path),
      ArrowUp: () => focusRow(rows[index - 1]?.entry.path),
      Home: () => focusRow(rows[0]?.entry.path),
      End: () => focusRow(rows.at(-1)?.entry.path),
      ArrowRight:
        entry.kind !== "folder"
          ? undefined
          : isOpenFolder
            ? () =>
                focusRow(
                  rows[index + 1]?.parent === entry.path ? rows[index + 1]?.entry.path : undefined,
                )
            : () => toggle(entry.path),
      ArrowLeft: isOpenFolder ? () => toggle(entry.path) : () => focusRow(here.parent),
      Enter: entry.kind === "folder" ? () => toggle(entry.path) : undefined,
    };
    const action = keys[event.key];
    if (action === undefined) return;
    event.preventDefault();
    action();
  };

  return (
    <nav className="file-tree" aria-label="目錄樹">
      <ul
        ref={treeRef}
        role="tree"
        aria-label="目錄樹"
        className="file-tree-level"
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          if (event.target instanceof HTMLElement) setActive(event.target.dataset["entryPath"]);
        }}
      >
        <Entries
          entries={entries}
          depth={0}
          current={current}
          expanded={expanded}
          tabStop={tabStop}
          toggle={toggle}
          groupId={(path) => `${idPrefix}-${rows.findIndex((row) => row.entry.path === path)}`}
        />
      </ul>
    </nav>
  );
};
