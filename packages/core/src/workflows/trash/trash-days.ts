// How the trash page (垃圾桶) lists the deleted files: by the day they were deleted.
import { type Day, localDay } from "../../core/tasks/index.ts";
import { daysLeft } from "../../sync/history.ts";
import type { TrashedFile } from "../../sync/protocol.ts";

/** A deleted file, and how many days it can still be restored for, today counted. */
export type TrashRow = { readonly file: TrashedFile; readonly daysLeft: number };

/** The files deleted on one day, where this device is. */
export type TrashDay = { readonly day: Day; readonly rows: readonly TrashRow[] };

/** `files`, the last deleted first, day by day as seen at `now`. */
export const trashDaysOf = (files: readonly TrashedFile[], now: Date): readonly TrashDay[] => {
  const days: { readonly day: Day; readonly rows: TrashRow[] }[] = [];
  for (const file of files.toSorted((one, other) => other.deletedAt - one.deletedAt)) {
    const day = localDay(new Date(file.deletedAt));
    const row = { file, daysLeft: daysLeft(file.deletedAt, now.getTime(), file.keptUntil) };
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  return days;
};
