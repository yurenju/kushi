import type { Result } from "../../lib/result/index.ts";
import { mergeSettingsTexts, type ParseSettingsError, settingsPath } from "../settings/index.ts";
import { mergeTasksTexts, type ParseTasksError, taskStorePath } from "../tasks/index.ts";

/**
 * Merges the text of a file changed in two places: `theirs`, where the
 * result is to be written (the server, the folder), and `ours`. It is
 * `theirs` itself when ours has nothing more, so nothing needs writing
 * (two devices would otherwise go on writing for each other), and `ours`
 * itself when theirs has nothing more. An error when either cannot be
 * merged: both are then kept, ours in a conflict copy (衝突副本).
 */
export type Merger = (
  theirs: string,
  ours: string,
) => Result<string, ParseTasksError | ParseSettingsError>;

/** The files that are merged, by path. */
const mergers: ReadonlyMap<string, Merger> = new Map<string, Merger>([
  [taskStorePath, mergeTasksTexts],
  [settingsPath, mergeSettingsTexts],
]);

/**
 * How the file at `path` is merged when it was changed in two places;
 * undefined for every file but the tasks file and the settings file, whose
 * two versions are both kept instead.
 */
export const mergerFor = (path: string): Merger | undefined => mergers.get(path);
