import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { isNote, type VaultEntry, visibleTree } from "../../core/vault/index.ts";
import { match } from "../../lib/result/index.ts";
import { useVault } from "./vault-context.ts";

/** Each level indents by 1.25em (FileTree in docs/design-system.md). */
const indent = (depth: number) => ({
  paddingInlineStart: `calc(var(--space-2) + ${depth * 1.25}em)`,
});

const Entries = (props: {
  readonly entries: readonly VaultEntry[];
  readonly depth: number;
  readonly current: string | undefined;
  readonly expanded: ReadonlySet<string>;
  readonly toggle: (path: string) => void;
}) => (
  <ul className="file-tree-level">
    {props.entries.map((entry) => (
      <li key={entry.path}>
        {entry.kind === "folder" ? (
          <>
            <button
              type="button"
              className="file-tree-row"
              data-entry-path={entry.path}
              style={indent(props.depth)}
              aria-expanded={props.expanded.has(entry.path)}
              onClick={() => props.toggle(entry.path)}
            >
              {entry.name}
            </button>
            {props.expanded.has(entry.path) && (
              <Entries {...props} entries={entry.children} depth={props.depth + 1} />
            )}
          </>
        ) : isNote(entry.path) ? (
          <Link
            to="/n/$"
            params={{ _splat: entry.path }}
            className="file-tree-row"
            data-entry-path={entry.path}
            style={indent(props.depth)}
            aria-current={entry.path === props.current ? "page" : undefined}
          >
            {entry.name}
          </Link>
        ) : (
          <span
            className="file-tree-row file-tree-other"
            data-entry-path={entry.path}
            style={indent(props.depth)}
          >
            {entry.name}
          </span>
        )}
      </li>
    ))}
  </ul>
);

/**
 * The file tree (目錄樹) in the sidebar: folders open and close on click,
 * all closed at first; notes open on click; other files are only listed.
 */
export const FileTree = () => {
  const vault = useVault();
  const { _splat: current } = useParams({ strict: false });
  const [entries, setEntries] = useState<readonly VaultEntry[]>([]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let live = true;
    void vault.listTree().then((listed) => {
      if (!live) return;
      match(listed, {
        Ok: ({ value }) => setEntries(visibleTree(value)),
        // Nothing to list; the tree stays empty.
        Err: () => setEntries([]),
      });
    });
    return () => {
      live = false;
    };
  }, [vault]);

  const toggle = (path: string) =>
    setExpanded((open) => {
      const next = new Set(open);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return (
    <nav className="file-tree" aria-label="目錄樹">
      <Entries entries={entries} depth={0} current={current} expanded={expanded} toggle={toggle} />
    </nav>
  );
};
