// Linking a task to a folder (連結目錄, ADR 0023) for an agent: what is to be
// written in its main note (主筆記), by the same rules as in the app
// (packages/core/src/workflows/tasks/link-folder.ts). Nothing is written here.
import { saysDay, fromTemplate } from "@kushi/core/core/daily-notes/index.ts";
import { vaultFilesOfPaths } from "@kushi/core/core/links/index.ts";
import type { SettingsFile } from "@kushi/core/core/settings/index.ts";
import {
  type Day,
  linkedTasksIn,
  mainNoteName,
  mainNotesIn,
  type Task,
  type TasksFile,
  withDescription,
} from "@kushi/core/core/tasks/index.ts";
import { childPath, matchKey, nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { descriptionAt } from "@kushi/core/editor/core/index.ts";
import { fail, gen, ok, type Result } from "@kushi/core/lib/result/index.ts";

/** Why the settings, which say what a main note starts from, cannot be used. */
export type SettingsProblem = {
  readonly error: "unreadable_settings_file" | "newer_settings_file";
};

/** Why a task was not linked to a folder. */
export type LinkProblem =
  | SettingsProblem
  /** The folder is another task's. */
  | {
      readonly error: "folder_linked";
      readonly task: { readonly id: string; readonly title: string };
    }
  /** Something else is at `path`, where the folder, one above it or the main note goes. */
  | { readonly error: "path_taken"; readonly path: NotePath }
  /** What is at `path` has the name of a folder to be made, but for its case or the width of its letters. */
  | { readonly error: "similar_name"; readonly path: NotePath }
  /** The main note, or the template of a new one, is not UTF-8 text. */
  | { readonly error: "not_text"; readonly path: NotePath }
  /** The template says the day, and the user's was not given. */
  | { readonly error: "today_needed" }
  /** The main note would be over the size of a note. */
  | {
      readonly error: "main_note_too_large";
      readonly path: NotePath;
      readonly size: number;
      readonly limit: number;
    };

/** What linking looks at in the vault, as it is then. */
export type LinkingVault = {
  readonly entries: readonly { readonly path: NotePath; readonly isFolder: boolean }[];
  /** The text of the note at a path; undefined for one that is not text. */
  readonly textOf: (path: NotePath) => string | undefined;
  readonly settings: Result<SettingsFile, SettingsProblem>;
};

/** The folder linked to, as it is written in the vault, and the main note to write; none when it has all it needs. */
export type LinkPlan = {
  readonly folder: NotePath;
  readonly note?: { readonly path: NotePath; readonly text: string; readonly isNew: boolean };
};

/** The folder asked for as `wanted`: the one there is, however its name is composed, or else where a new one goes. */
const folderAt = (
  entries: LinkingVault["entries"],
  wanted: NotePath,
): Result<NotePath, LinkProblem> =>
  gen(function* () {
    let at: NotePath | undefined;
    let isThere = true;
    for (const name of wanted.split("/")) {
      const path = childPath(at, name);
      at = path;
      if (!isThere) continue;
      const depth = path.split("/").length;
      const like = entries.filter(
        (entry) =>
          entry.path.split("/").length === depth && matchKey(entry.path) === matchKey(path),
      );
      const found =
        like.find((entry) => entry.path === path) ??
        like.find((entry) => nfc(entry.path) === nfc(path));
      const [similar] = like;
      if (found === undefined && similar !== undefined) {
        return yield* fail({ error: "similar_name" as const, path: similar.path });
      }
      if (found?.isFolder === false) {
        return yield* fail({ error: "path_taken" as const, path: found.path });
      }
      isThere = found !== undefined;
      at = found?.path ?? path;
    }
    return at ?? wanted;
  });

/** What a new main note starts with: the note the settings name, blank when there is none. */
const startOf = (
  { entries, textOf, settings }: LinkingVault,
  today: Day | undefined,
): Result<string, LinkProblem> =>
  gen(function* () {
    const { template } = (yield* settings).taskFolders;
    if (template === undefined) return "";
    const path = entries.find(
      (entry) => !entry.isFolder && nfc(entry.path) === nfc(template),
    )?.path;
    if (path === undefined) return "";
    const text = textOf(path);
    if (text === undefined) return yield* fail({ error: "not_text" as const, path });
    if (saysDay(text) && today === undefined) {
      return yield* fail({ error: "today_needed" as const });
    }
    // A new note starts without the mark some editors put before the text.
    return fromTemplate(text.replace(/^\uFEFF/, ""), today ?? "");
  });

/**
 * What links `task` of `file` to the folder `wanted`, one there is or a new
 * one: its description goes to the end of the main note there, or into a new
 * one. Linked there already, it gets what it lacks: a main note, or a
 * description it was given since.
 */
export const planLink = (
  file: TasksFile,
  task: Task,
  wanted: NotePath,
  today: Day | undefined,
  vault: LinkingVault,
): Result<LinkPlan, LinkProblem> =>
  gen(function* () {
    const { entries, textOf } = vault;
    const folder = yield* folderAt(entries, wanted);
    // The first one's, when two devices linked it to two (ADR 0023): that one may mend it.
    const [first] = linkedTasksIn(file).linkedTo(folder);
    if (first !== undefined && first.id !== task.id) {
      const { id, title } = first;
      return yield* fail({ error: "folder_linked" as const, task: { id, title } });
    }
    const files = entries.flatMap(({ path, isFolder }) => (isFolder ? [] : [path]));
    const there = mainNotesIn(files).of(folder);
    const path = there ?? childPath(folder, mainNoteName);
    if (there === undefined && entries.some((entry) => entry.path === path)) {
      return yield* fail({ error: "path_taken" as const, path });
    }
    const before = yield* there === undefined ? startOf(vault, today) : ok(textOf(there));
    if (before === undefined) return yield* fail({ error: "not_text" as const, path });
    const description = descriptionAt(vaultFilesOfPaths(files), path, task.description);
    const text = withDescription(before, description);
    const isNew = there === undefined;
    return isNew || text !== before ? { folder, note: { path, text, isNew } } : { folder };
  });
