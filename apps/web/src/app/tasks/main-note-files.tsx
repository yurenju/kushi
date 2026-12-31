import { useId, useState, useSyncExternalStore } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { otherFilesIn } from "@kushi/core/core/tasks/index.ts";
import {
  canOpen,
  folderOf,
  nameOf,
  type NotePath,
  parseNotePath,
  type VaultFile,
} from "@kushi/core/core/vault/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { BLANK_ATTRIBUTE } from "../../editor/view/index.ts";
import { FileName } from "../vault/file-name.tsx";
import { spacedPath } from "../vault/spaced-path.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import "../styles/tasks.css";
import { timeText } from "../vault/note-time.ts";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";

/** How many are listed before the rest is asked for. */
const LISTED_FIRST = 10;

/** The space around the files is the note's, whose text is above. */
const blank = { [BLANK_ATTRIBUTE]: "" };

/**
 * 目錄裡的檔案, under a main note's text (專案畫面 in docs/design-system.md):
 * the other files in its folder, at every depth, the last modified first.
 * Nothing while there are none.
 */
export const MainNoteFiles = (props: {
  /** Where the main note is. */
  readonly path: NotePath;
  readonly clock: Clock;
}) => {
  const { path } = props;
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const [showsAll, setShowsAll] = useState(false);
  const name = useId();
  const others = otherFilesIn(path, files ?? []);
  if (others.length === 0) return null;
  const listed = showsAll ? others : others.slice(0, LISTED_FIRST);
  const now = props.clock.now();
  return (
    <section className="main-note-files" aria-labelledby={name} {...blank}>
      <header className="task-group-head" {...blank}>
        <h2 id={name} className="task-group-name">
          {t(taskFoldersMessages.otherFiles)}
        </h2>
        <span className="task-group-count" aria-hidden="true">
          {others.length}
        </span>
      </header>
      <ul>
        {listed.map((file) => (
          <li key={file.path}>
            <Row file={file} mainNote={path} time={timeText(file.modifiedAt, now)} />
          </li>
        ))}
      </ul>
      {listed.length < others.length && (
        <button type="button" className="main-note-more" onClick={() => setShowsAll(true)}>
          {t(taskFoldersMessages.moreFiles, { count: others.length - listed.length })}
        </button>
      )}
    </section>
  );
};

/** The folders between the main note's and the file at `path`, if it is in one. */
const subfolderOf = (path: NotePath, mainNote: NotePath): string | undefined => {
  const [folder, top] = [folderOf(path), folderOf(mainNote)];
  if (folder === undefined || top === undefined || folder.length === top.length) return undefined;
  const below = parseNotePath(folder.slice(top.length + 1));
  return below._tag === "Ok" ? spacedPath(below.value) : undefined;
};

const Row = (props: {
  readonly file: VaultFile;
  readonly mainNote: NotePath;
  readonly time: string | undefined;
}) => {
  const { path } = props.file;
  const subfolder = subfolderOf(path, props.mainNote);
  const parts = (
    <>
      <span className="main-note-file-name">
        <FileName name={nameOf(path)} />
        {subfolder !== undefined && <span className="main-note-file-folder">{subfolder}</span>}
      </span>
      {props.time !== undefined && <span className="main-note-file-time">{props.time}</span>}
    </>
  );
  return canOpen(path) ? (
    <PaneLink item={{ kind: "file", path }} className="main-note-file">
      {parts}
    </PaneLink>
  ) : (
    <span className="main-note-file main-note-file-other">{parts}</span>
  );
};
