/** Finding a note by its name: what 快速切換 (Quick Switcher) lists, and 加入筆記… on a canvas (白板). */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  createLinkSearch,
  type LinkSuggestion,
  type LinkTarget,
  type ModifiedTimes,
  SUGGESTION_LIMIT,
  type VaultFiles,
} from "@kushi/core/core/links/index.ts";
import { recentToShow } from "@kushi/core/core/recent-notes/index.ts";
import { folderOf, isNote, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useMainNoteTitles } from "../tasks/main-note-titles.ts";
import { useRecentNotes } from "../vault/recent-notes.ts";

/** How a note's folder is shown: its path from the root, the root itself as `/`. */
export const shownFolder = (path: NotePath): string => folderOf(path) ?? "/";

/** The search over what Kushi can open of `files`, made once for them and `times`. */
const useNoteSearch = (files: VaultFiles | undefined, times: ModifiedTimes) =>
  useMemo(
    () =>
      files === undefined
        ? undefined
        : createLinkSearch(files, { only: "openable", written: times }),
    [files, times],
  );

/** Every file of `files` by its path, made once for them. */
const useTargetsByPath = (files: VaultFiles | undefined) =>
  useMemo(
    () => new Map<NotePath, LinkTarget>(files?.targets.map((target) => [target.path, target])),
    [files],
  );

/** The notes at `paths` as the search lists notes, those not in the listing left out, nothing marked. */
export const unmarked = (
  paths: readonly NotePath[],
  targets: ReadonlyMap<NotePath, LinkTarget>,
): LinkSuggestion[] =>
  paths.flatMap((path) => {
    const target = targets.get(path);
    const name = target?.names[0];
    return target === undefined || name === undefined
      ? []
      : [{ target, name, nameMatches: [], folderMatches: [] }];
  });

/** The first `SUGGESTION_LIMIT` notes of `files` by name, not `open`, the note open now. */
const notesByName = (files: VaultFiles | undefined, open: NotePath | undefined): NotePath[] => {
  const paths: NotePath[] = [];
  for (const { path } of files?.targets ?? []) {
    if (paths.length === SUGGESTION_LIMIT) break;
    if (isNote(path) && path !== open) paths.push(path);
  }
  return paths;
};

export type NoteFinder = {
  /** The vault as last listed, main notes (主筆記) by their titles; undefined until it first is, with nothing to find. */
  readonly files: VaultFiles | undefined;
  readonly targets: ReadonlyMap<NotePath, LinkTarget>;
  /**
   * The notes and canvases whose name matches `query`, found and ranked as
   * the link suggestions are (ADR 0006); for nothing typed the recent notes,
   * or until there are any, notes by name. Not `open` then.
   */
  readonly find: (query: string) => readonly LinkSuggestion[];
};

/**
 * Finds notes in the vault; `open` is the file on screen now, `times` when
 * the files were last modified (`VaultListing.modifiedNow`) as of when the box
 * opened: a file saved, or listed again, while it is open moves nothing in it.
 */
export const useNoteFinder = (open: NotePath | undefined, times: ModifiedTimes): NoteFinder => {
  const titles = useMainNoteTitles();
  const files = useSyncExternalStore(titles.subscribe, titles.files);
  const search = useNoteSearch(files, times);
  const targets = useTargetsByPath(files);
  const recentNotes = useRecentNotes();
  const find = useCallback(
    (query: string) => {
      if (query.trim() !== "") return search?.search(query) ?? [];
      const recent = unmarked(recentToShow(recentNotes.list(), open), targets);
      return recent.length > 0 ? recent : unmarked(notesByName(files, open), targets);
    },
    [files, search, targets, recentNotes, open],
  );
  return { files, targets, find };
};
