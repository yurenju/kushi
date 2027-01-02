// How the activity log (活動紀錄) reads on screen: entries grouped by day,
// each a time, a sentence whose paths are links, details, and who made it.
// No React here, so the wording stays in one place as more kinds of entry
// come (merged edits, conflict copies, reports).
import { type Day, dayAway, localDay, taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { folderOf, isNote, type NotePath } from "@kushi/core/core/vault/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { isProblem } from "@kushi/core/sync/activity.ts";
import { KEPT_MS } from "@kushi/core/sync/history.ts";
import { browserIn } from "@kushi/core/sync/device-name.ts";
import type {
  ActivityActor,
  ActivityEntry,
  ImportFailedReason,
  ReportEvent,
  ResolvedHow,
  UnsyncedReason,
} from "@kushi/core/sync/protocol.ts";
import { sizeLabel } from "../size-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { longDate, timeOfDay } from "../days/day-text.ts";
import { activityMessages as messages } from "./activity.messages.ts";

/** A piece of an entry's sentence: text, a path that opens its file, 任務, which opens the task page, or 垃圾桶. */
export type SentencePart =
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "File"; readonly path: NotePath }
  | { readonly _tag: "Tasks" }
  /** 垃圾桶, which opens the trash page. */
  | { readonly _tag: "Trash"; readonly text: string };

/** An entry as the screen shows it. */
export type EntryView = {
  readonly id: string;
  /** The time it happened, "HH:MM". */
  readonly time: string;
  readonly sentence: readonly SentencePart[];
  /** A line under the sentence, absent when there is nothing more to say. */
  readonly detail?: string | readonly SentencePart[];
  /**
   * What is listed under it, each item a sentence of its own: the notes a
   * rename rewrote the links of (each opening its note), or the files an
   * import left out, with why.
   */
  readonly list?: { readonly label: string; readonly items: readonly (readonly SentencePart[])[] };
  /** Who made it. */
  readonly actor: string;
  /** Whether it is a problem (問題), marked as one. */
  readonly problem: boolean;
  /** What moved, when it is a rename or a move: what 復原 would move back. */
  readonly made?: { readonly from: NotePath; readonly to: NotePath };
};

/** A day of the log: its heading, and its entries, newest first. */
export type DayView = {
  readonly day: Day;
  readonly label: string;
  readonly entries: readonly EntryView[];
};

/** How long a deleted file stays in the trash: the entry says so while it can be restored. */
const TRASH_KEPT_MS = KEPT_MS;

type Sentence = readonly SentencePart[];

const text = (value: string): SentencePart => ({ _tag: "Text", text: value });
const file = (path: NotePath): Sentence => {
  if (path === taskStorePath) return [{ _tag: "Tasks" }];
  // Kushi opens nothing else in there: a conflict copy of the tasks, say.
  return [path.startsWith(".kushi/") ? text(path) : { _tag: "File", path }];
};

const A_SPACE_BEFORE = /^\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/u;
const A_SPACE_AFTER = /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\s+$/u;

/** `sentence` without the spaces that set a path apart from Chinese or Japanese where 任務, a word, is in its place. */
const spaced = (sentence: Sentence): Sentence =>
  sentence.map((part, index) => {
    if (part._tag !== "Text") return part;
    const { text: value } = part;
    const before =
      sentence[index - 1]?._tag === "Tasks" ? value.replace(A_SPACE_BEFORE, "") : value;
    return text(sentence[index + 1]?._tag === "Tasks" ? before.replace(A_SPACE_AFTER, "") : before);
  });

/** `message` as a sentence, a file in it a link. */
const sentenceOf = <Variables extends string>(
  message: Message<Variables>,
  values: {
    readonly [Name in Variables]: Name extends "count" ? number : string | number | Sentence;
  },
): Sentence =>
  t.compose<Sentence, Variables>(
    (pieces) => pieces.flatMap((piece) => (typeof piece === "string" ? [text(piece)] : piece)),
    message,
    values,
  );

/** Which of the last two days `day` is, seen from `today`. */
const nearDay = (day: Day, today: Day): "today" | "yesterday" | undefined =>
  day === today ? "today" : day === dayAway(today, -1) ? "yesterday" : undefined;

/** The heading of a day: 今天, 昨天, or the date alone. */
export const dayHeading = (day: Day, today: Day): string => {
  const near = nearDay(day, today);
  const date = longDate(day, today);
  return near === undefined ? date : t(messages[near], { date });
};

/** Who made a change, as the log names them. */
export const actorLabel = ({ kind, name }: ActivityActor): string => {
  if (kind === "integrationKey") {
    return name === undefined ? t(messages.keyGone) : t(messages.key, { name });
  }
  if (name === undefined) return t(messages.deviceGone);
  const known = browserIn(name);
  if (known === undefined) return name;
  const { client, browser, system } = known;
  return client === undefined
    ? t(messages.device, { browser, system })
    : t(messages.deviceInApp, { app: client, browser, system });
};

type MoveEvent = {
  readonly from: NotePath;
  readonly to: NotePath;
  readonly rewritten?: readonly NotePath[];
};

/** That a deleted file is in the trash, which 垃圾桶 in it opens. */
const inTrash = (): Sentence =>
  sentenceOf(messages.inTrash, { trash: [{ _tag: "Trash", text: t(messages.trash) }] });

/** What an entry says: its sentence, and what more there is to say. */
type Told = Pick<EntryView, "sentence" | "detail" | "list">;

const MOVED = {
  File: {
    renamed: [messages.renamedFile, messages.renamedFileLinks],
    moved: [messages.movedFile, messages.movedFileLinks],
  },
  Folder: {
    renamed: [messages.renamedFolder, messages.renamedFolderLinks],
    moved: [messages.movedFolder, messages.movedFolderLinks],
  },
} as const;

/** A move: 改名成 when it stays in its folder, 搬到 when it leaves it; and the notes it rewrote the links of. */
const movedTold = (kind: "File" | "Folder", { from, to, rewritten = [] }: MoveEvent): Told => {
  const [alone, withLinks] = MOVED[kind][folderOf(from) === folderOf(to) ? "renamed" : "moved"];
  const paths = { from, to: kind === "File" ? file(to) : to };
  if (rewritten.length === 0) return { sentence: sentenceOf(alone, paths) };
  return {
    sentence: sentenceOf(withLinks, { ...paths, count: rewritten.length }),
    list: { label: t(messages.relinked), items: rewritten.map(file) },
  };
};

/** Why a file of an import did not come in, as the list under the import says. */
const importFailedText = (reason: ImportFailedReason): string => {
  switch (reason._tag) {
    case "TooLarge":
      return t(messages.tooLarge, sizesOf(reason));
    case "Unreadable":
      return t(messages.notReadable);
    case "Exists":
      return t(messages.alreadyThere);
    case "WriteFailed":
      return t(messages.notWritten);
    default:
      return unreachable(reason);
  }
};

const sizesOf = ({ size, limit }: { readonly size: number; readonly limit: number }) => ({
  size: sizeLabel(size),
  limit: sizeLabel(limit),
});

/** What an import's report says: how many files came in, and the files left out under it. */
const importedTold = (event: ReportEvent & { type: "imported" }, vaultName: string): Told => {
  const { imported: count, notImported: left, failed } = event;
  const folder = event.folder ?? vaultName;
  if (left === 0) return { sentence: sentenceOf(messages.imported, { folder, count }) };
  const unlisted = left - failed.length;
  // Not in the vault, so not links.
  const items = [
    ...failed.map(({ path, reason }) =>
      t(messages.notImportedWhy, { path, why: importFailedText(reason) }),
    ),
    ...(unlisted > 0 ? [t(messages.moreNotImported, { count: unlisted })] : []),
  ];
  return {
    sentence: sentenceOf(messages.importedPart, { folder, count, left }),
    list: { label: t(messages.notImported), items: items.map((item) => [text(item)]) },
  };
};

/**
 * What a report (回報) says, a file that did not sync, one no longer so, or
 * an import done, and what more there is to say.
 */
const reported = (event: ReportEvent, vaultName: string): Told => {
  switch (event.type) {
    case "imported":
      return importedTold(event, vaultName);
    case "unsynced": {
      const { reason, keptIn } = event;
      const path = file(event.path);
      if (reason._tag === "ServerFailed") {
        return {
          sentence: sentenceOf(messages.syncFailed, { path }),
          detail: t(messages.serverError, { status: String(reason.status) }),
        };
      }
      if (reason._tag === "ChangedElsewhere") {
        return {
          sentence: sentenceOf(messages.notDeleted, { path }),
          detail: t(messages.notDeletedWhy),
        };
      }
      return {
        sentence: sentenceOf(messages.notSynced, { path }),
        detail:
          keptIn === undefined
            ? t(messages.tooLargeToSync, sizesOf(reason))
            : t(messages.tooLargeKept, { ...sizesOf(reason), folder: keptIn }),
      };
    }
    case "resolved": {
      const path = file(event.path);
      switch (event.how) {
        case "synced":
          return { sentence: sentenceOf(messages.synced, { path }) };
        case "excluded":
          return {
            sentence: sentenceOf(messages.noLongerSynced, { path }),
            detail: t(messages.excluded),
          };
        case "deleted":
          // Gone, so not a link.
          return { sentence: sentenceOf(messages.deletedUnsynced, { path: event.path }) };
        case "reasonChanged":
          return {
            sentence: sentenceOf(messages.reasonChanged, { path }),
            detail: t(messages.newReason),
          };
        default:
          return unreachable(event.how);
      }
    }
    default:
      return unreachable(event);
  }
};

/** What happened, in a sentence, and what more there is to say. */
const told = (entry: ActivityEntry, now: Date, vaultName: string): Told => {
  const { event } = entry;
  switch (event.type) {
    case "create":
      return {
        sentence:
          event.kind === "file"
            ? sentenceOf(messages.created, { path: file(event.path) })
            : sentenceOf(messages.createdFolder, { path: event.path }),
      };
    case "write": {
      const sentence = sentenceOf(messages.changed, { path: file(event.path) });
      if (event.reason === "renameLinks") return { sentence, detail: t(messages.changedByRename) };
      // Saves merged into one entry tell the time they span.
      const since = entry.since === undefined ? undefined : timeOfDay(new Date(entry.since));
      const until = timeOfDay(new Date(entry.at));
      return since === undefined || since === until
        ? { sentence }
        : { sentence, detail: `${since}–${until}` };
    }
    case "delete": {
      if (event.kind === "folder") {
        return { sentence: sentenceOf(messages.deletedFolder, { path: event.path }) };
      }
      const sentence = sentenceOf(messages.deleted, { path: event.path });
      return now.getTime() - entry.at < TRASH_KEPT_MS
        ? { sentence, detail: inTrash() }
        : { sentence };
    }
    case "moveFile":
      return movedTold("File", event);
    case "moveFolder":
      return movedTold("Folder", event);
    case "conflictCopy":
      return {
        sentence: sentenceOf(messages.conflictCopy, {
          path: file(event.from),
          copy: file(event.path),
        }),
      };
    case "unsynced":
    case "resolved":
    case "imported":
      return reported(event, vaultName);
    default:
      return unreachable(event);
  }
};

/**
 * `entries`, newest first, grouped by the day they happened on, as seen
 * `now`, in the vault named `vaultName` (what names its root).
 */
export const daysOf = (
  entries: readonly ActivityEntry[],
  now: Date,
  vaultName: string,
): DayView[] => {
  const today = localDay(now);
  const days: { day: Day; label: string; entries: EntryView[] }[] = [];
  for (const entry of entries) {
    const { event } = entry;
    const date = new Date(entry.at);
    const day = localDay(date);
    const { sentence, detail, list } = told(entry, now, vaultName);
    const view: EntryView = {
      id: entry.id,
      time: timeOfDay(date),
      sentence: spaced(sentence),
      ...(detail === undefined ? {} : { detail }),
      ...(list === undefined ? {} : { list }),
      actor: actorLabel(entry.actor),
      problem: isProblem(event),
      ...(event.type === "moveFile" || event.type === "moveFolder"
        ? { made: { from: event.from, to: event.to } }
        : {}),
    };
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(view);
    else days.push({ day, label: dayHeading(day, today), entries: [view] });
  }
  return days;
};

/** What was done to one thing, by what it was. */
type OfOne = { readonly note: Message; readonly file: Message; readonly folder: Message };
type OfOneFile = Omit<OfOne, "folder">;

const CREATED: OfOne = {
  note: messages.sumCreatedNote,
  file: messages.sumCreatedFile,
  folder: messages.sumCreatedFolder,
};
const CHANGED: OfOneFile = { note: messages.sumChangedNote, file: messages.sumChangedFile };
const DELETED: OfOne = {
  note: messages.sumDeletedNote,
  file: messages.sumDeletedFile,
  folder: messages.sumDeletedFolder,
};
const MOVED_ONE: OfOne = {
  note: messages.sumMovedNote,
  file: messages.sumMovedFile,
  folder: messages.sumMovedFolder,
};
const UNSYNCED: Readonly<Record<UnsyncedReason["_tag"], OfOneFile>> = {
  TooLarge: { note: messages.sumNotSyncedNote, file: messages.sumNotSyncedFile },
  ServerFailed: { note: messages.sumSyncFailedNote, file: messages.sumSyncFailedFile },
  ChangedElsewhere: { note: messages.sumNotDeletedNote, file: messages.sumNotDeletedFile },
};
const NO_LONGER: OfOneFile = { note: messages.sumNoLongerNote, file: messages.sumNoLongerFile };
const RESOLVED: Readonly<Record<ResolvedHow, OfOneFile>> = {
  synced: { note: messages.sumSyncedNote, file: messages.sumSyncedFile },
  excluded: NO_LONGER,
  deleted: NO_LONGER,
  reasonChanged: { note: messages.sumReasonNote, file: messages.sumReasonFile },
};

/** Of `did`, what it says for the file at `path`: a note, or any other. */
const toFile = (did: OfOneFile, path: NotePath): string => t(isNote(path) ? did.note : did.file);

/** What happened, said short enough for the sync status: no paths, only how many. */
const summed = ({ event }: ActivityEntry): string => {
  switch (event.type) {
    case "create":
      return event.kind === "folder" ? t(CREATED.folder) : toFile(CREATED, event.path);
    case "write":
      return toFile(CHANGED, event.path);
    case "delete":
      return event.kind === "folder" ? t(DELETED.folder) : toFile(DELETED, event.path);
    case "moveFile":
      return toFile(MOVED_ONE, event.to);
    case "moveFolder":
      return t(MOVED_ONE.folder);
    case "conflictCopy":
      return t(messages.sumConflict);
    case "unsynced":
      return toFile(UNSYNCED[event.reason._tag], event.path);
    case "resolved":
      return toFile(RESOLVED[event.how], event.path);
    case "imported": {
      const { imported: count, notImported: left } = event;
      return left === 0
        ? t(messages.sumImported, { count })
        : t(messages.sumImportedPart, { count, left });
    }
    default:
      return unreachable(event);
  }
};

/**
 * The latest entry of the log, summed up after the sync status's link to
 * it, as seen `now`: 「最近：09:12 改了 1 篇筆記」, the day before the time
 * when it was not today.
 */
export const latestSummary = (entry: ActivityEntry, now: Date): string => {
  const at = new Date(entry.at);
  const [day, today] = [localDay(at), localDay(now)];
  const said = { time: timeOfDay(at), what: summed(entry) };
  const near = nearDay(day, today);
  if (near === "today") return t(messages.latest, said);
  return near === "yesterday"
    ? t(messages.latestYesterday, said)
    : t(messages.latestOn, { ...said, date: longDate(day, today) });
};
