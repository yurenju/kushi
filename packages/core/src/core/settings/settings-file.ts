import { parseJson } from "../../lib/json/index.ts";
import { isMoment } from "../../lib/moment/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { err, fail, gen, mapError, ok, type Result } from "../../lib/result/index.ts";
import { DAILY_NOTES_SUBFOLDERS, type DailyNotesSubfolders } from "../daily-notes/index.ts";
import { isMaxEdge } from "../images/index.ts";
import { noPublishing, parsePublishing, publishingJson } from "../publishing/index.ts";
import { WEEK_STARTS, type WeekStartsOn } from "../tasks/index.ts";
import { childPath, type NotePath, parseNotePath } from "../vault/index.ts";
import { type SettingsFile, VAULT_TOP } from "./settings.ts";

/**
 * Where a vault keeps its settings. As with the tasks file, no listing has
 * it: it is read and written by this fixed path.
 */
export const settingsPath = childPath(childPath(undefined, ".kushi"), "settings.json");

/** The version this Kushi writes: raised only by a change an older Kushi could not live with, never for a field added. */
const CURRENT_VERSION = 1;

/** The file was written by a newer Kushi: it is not used here, and never changed. */
export class NewerSettingsFile {
  readonly _tag = "NewerSettingsFile";
  constructor(readonly version: number) {}
}

/** The file cannot be read as settings: not JSON, or `where` (`dailyNotes.folder`, "" for the whole) is not what it should be. */
export class UnreadableSettingsFile {
  readonly _tag = "UnreadableSettingsFile";
  constructor(
    readonly problem:
      | { readonly _tag: "NotJson" }
      | { readonly _tag: "Malformed"; readonly where: string },
  ) {}
}

export type ParseSettingsError = NewerSettingsFile | UnreadableSettingsFile;

const malformed = (where: string) => new UnreadableSettingsFile({ _tag: "Malformed", where });

/** The path `value`, the field `where`, is; undefined when there is none. */
const parsePath = (
  value: unknown,
  where: string,
): Result<NotePath | undefined, UnreadableSettingsFile> =>
  gen(function* () {
    if (value === undefined) return undefined;
    if (typeof value !== "string") return yield* fail(malformed(where));
    return yield* mapError(parseNotePath(value), () => malformed(where));
  });

/** The rule for subfolders `value` names; undefined when there is none. */
const parseSubfolders = (
  value: unknown,
): Result<DailyNotesSubfolders | undefined, UnreadableSettingsFile> => {
  const known = DAILY_NOTES_SUBFOLDERS.find((each) => each === value);
  return known === undefined && value !== undefined
    ? err(malformed("dailyNotes.subfolders"))
    : ok(known);
};

/** The day weeks start on that `value` names; undefined when there is none. */
const parseWeekStart = (
  value: unknown,
): Result<WeekStartsOn | undefined, UnreadableSettingsFile> => {
  const known = WEEK_STARTS.find((each) => each === value);
  return known === undefined && value !== undefined ? err(malformed("weekStartsOn")) : ok(known);
};

/** What `text`, a settings file's, holds. */
export const parseSettingsFile = (text: string): Result<SettingsFile, ParseSettingsError> =>
  gen(function* () {
    const json = yield* mapError(
      parseJson(text),
      () => new UnreadableSettingsFile({ _tag: "NotJson" }),
    );
    if (!isRecord(json)) return yield* fail(malformed(""));
    const {
      version,
      changedAt,
      dailyNotes = {},
      taskFolders = {},
      publishing,
      images = {},
      weekStartsOn: rawWeekStart,
      ...unknown
    } = json;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      return yield* fail(malformed("version"));
    }
    if (version > CURRENT_VERSION) return yield* fail(new NewerSettingsFile(version));
    if (typeof changedAt !== "string" || !isMoment(changedAt)) {
      return yield* fail(malformed("changedAt"));
    }
    if (!isRecord(dailyNotes)) return yield* fail(malformed("dailyNotes"));
    const {
      folder: rawFolder,
      subfolders: rawSubfolders,
      template: rawTemplate,
      ...unknownDaily
    } = dailyNotes;
    const folder = yield* parsePath(rawFolder, "dailyNotes.folder");
    const subfolders = yield* parseSubfolders(rawSubfolders);
    const template = yield* parsePath(rawTemplate, "dailyNotes.template");
    if (!isRecord(taskFolders)) return yield* fail(malformed("taskFolders"));
    const { folder: rawInto, template: rawStart, ...unknownTasks } = taskFolders;
    const into =
      rawInto === VAULT_TOP ? VAULT_TOP : yield* parsePath(rawInto, "taskFolders.folder");
    const start = yield* parsePath(rawStart, "taskFolders.template");
    const publishes =
      publishing === undefined
        ? noPublishing
        : yield* mapError(parsePublishing(publishing), ({ where }) =>
            malformed(where === "" ? "publishing" : `publishing.${where}`),
          );
    if (!isRecord(images)) return yield* fail(malformed("images"));
    const { maxEdge, ...unknownImages } = images;
    if (maxEdge !== undefined && !isMaxEdge(maxEdge)) {
      return yield* fail(malformed("images.maxEdge"));
    }
    const weekStartsOn = yield* parseWeekStart(rawWeekStart);
    return {
      changedAt,
      dailyNotes: { folder, subfolders, template, unknown: unknownDaily },
      taskFolders: { folder: into, template: start, unknown: unknownTasks },
      publishing: publishes,
      images: { maxEdge, unknown: unknownImages },
      weekStartsOn,
      unknown,
    };
  });

/** The text of a settings file holding `file`, laid out to be read by a person. */
export const writeSettingsFile = ({
  changedAt,
  dailyNotes,
  taskFolders,
  publishing,
  images,
  weekStartsOn,
  unknown,
}: SettingsFile): string => {
  const { folder, subfolders, template } = dailyNotes;
  const ofTasks = {
    ...(taskFolders.folder === undefined ? {} : { folder: taskFolders.folder }),
    ...(taskFolders.template === undefined ? {} : { template: taskFolders.template }),
    ...taskFolders.unknown,
  };
  const ofPublishing = publishingJson(publishing);
  const ofImages = {
    ...(images.maxEdge === undefined ? {} : { maxEdge: images.maxEdge }),
    ...images.unknown,
  };
  const file = {
    version: CURRENT_VERSION,
    changedAt,
    dailyNotes: {
      ...(folder === undefined ? {} : { folder }),
      ...(subfolders === undefined ? {} : { subfolders }),
      ...(template === undefined ? {} : { template }),
      ...dailyNotes.unknown,
    },
    // Not in a vault that says nothing of them, as before there were any.
    ...(Object.keys(ofTasks).length === 0 ? {} : { taskFolders: ofTasks }),
    ...(ofPublishing === undefined ? {} : { publishing: ofPublishing }),
    ...(Object.keys(ofImages).length === 0 ? {} : { images: ofImages }),
    ...(weekStartsOn === undefined ? {} : { weekStartsOn }),
    ...unknown,
  };
  return `${JSON.stringify(file, undefined, 2)}\n`;
};
