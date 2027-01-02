/** What the trash page (垃圾桶) says of a deleted file, and of restoring. */
import { localDay } from "@kushi/core/core/tasks/index.ts";
import { folderOf } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { daysLeft } from "@kushi/core/sync/history.ts";
import type { TrashedFile } from "@kushi/core/sync/protocol.ts";
import type {
  NotRestored,
  RestoredFile,
  RestoreReport,
  WhyNotRestored,
} from "@kushi/core/workflows/trash/trash-session.ts";
import { t } from "../../lib/i18n/index.ts";
import { longDate, timeOfDay } from "../days/day-text.ts";
import { shownName } from "../vault/moving.ts";
import { spacedPath } from "../vault/spaced-path.ts";
import { trashMessages as messages } from "./trash.messages.ts";

/** Under the name of a file in the list: where it was, when it was deleted, how long it stays. */
export const rowText = ({ path, deletedAt }: TrashedFile, left: number): string => {
  const folder = folderOf(path);
  return [
    folder === undefined ? t(messages.topFolder) : spacedPath(folder),
    t(messages.deletedAt, { time: timeOfDay(new Date(deletedAt)) }),
    left > 1 ? t(messages.daysLeft, { count: left }) : t(messages.lastDay),
  ].join(" · ");
};

const leftText = ({ deletedAt, keptUntil }: TrashedFile, now: Date): string => {
  const left = daysLeft(deletedAt, now.getTime(), keptUntil);
  return left > 1 ? t(messages.fileDaysLeft, { count: left }) : t(messages.fileLastDay);
};

/** Above a file that is looked at: when it was deleted, from where, and how long it stays. */
export const deletedText = (file: TrashedFile, now: Date): string => {
  const { path, deletedAt } = file;
  const at = new Date(deletedAt);
  const when = {
    date: longDate(localDay(at), localDay(now)),
    time: timeOfDay(at),
    left: leftText(file, now),
  };
  const folder = folderOf(path);
  return folder === undefined
    ? t(messages.fileDeletedAtTop, when)
    : t(messages.fileDeleted, { ...when, folder: spacedPath(folder) });
};

const restoredText = ({ file, path }: RestoredFile): string => {
  const folder = folderOf(path);
  const name = shownName(path);
  if (path === file.path) {
    return folder === undefined
      ? t(messages.restoredToTop, { name })
      : t(messages.restored, { name, folder: spacedPath(folder) });
  }
  const taken = shownName(file.path);
  return folder === undefined
    ? t(messages.restoredAsAtTop, { name, taken })
    : t(messages.restoredAs, { name, folder: spacedPath(folder), taken });
};

const notRestoredText = ({ file, why }: NotRestored): string => {
  const name = shownName(file.path);
  switch (why) {
    case "offline":
      return t(messages.notRestoredOffline, { name });
    case "failed":
      return t(messages.notRestoredFailed, { name });
    case "gone":
      return t(messages.notRestoredGone, { name });
    case "folderTaken":
      return t(messages.notRestoredFolderTaken, {
        name,
        folder: spacedPath(folderOf(file.path) ?? ""),
      });
    default:
      return unreachable(why);
  }
};

/** Why some of several were not restored, in this order. */
const WHY_MANY = {
  offline: messages.manyOffline,
  failed: messages.manyFailed,
  gone: messages.manyGone,
  folderTaken: messages.manyFolderTaken,
} as const;
const WHYS: readonly WhyNotRestored[] = ["offline", "failed", "gone", "folderTaken"];

/** What a notice says came of restoring, and the lines under it. */
export const reportText = ({
  restored,
  left,
}: RestoreReport): { readonly text: string; readonly lines?: readonly string[] } => {
  const [done] = restored;
  const [not] = left;
  if (restored.length + left.length === 1) {
    if (done !== undefined) return { text: restoredText(done) };
    if (not !== undefined) return { text: notRestoredText(not) };
  }
  const lines = [
    ...WHYS.flatMap((why) => {
      const count = left.filter((file) => file.why === why).length;
      return count === 0 ? [] : [t(WHY_MANY[why], { count })];
    }),
    ...restored
      .filter(({ file, path }) => path !== file.path)
      .map(({ file, path }) =>
        t(messages.renamed, { path: spacedPath(shownPath(file)), name: shownName(path) }),
      ),
  ];
  return {
    text:
      done === undefined
        ? t(messages.noneRestored)
        : t(messages.restoredMany, { count: restored.length }),
    ...(lines.length === 0 ? {} : { lines }),
  };
};

/** Where `file` was, as it is shown. */
const shownPath = ({ path }: TrashedFile): string => {
  const folder = folderOf(path);
  return folder === undefined ? shownName(path) : `${folder}/${shownName(path)}`;
};
