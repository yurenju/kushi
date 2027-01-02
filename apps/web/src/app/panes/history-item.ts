/** The change history (修改紀錄) of a note as a pane has it: what of it is looked at is in its address. */
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { isNote, type NotePath } from "@kushi/core/core/vault/index.ts";

/** Whether what is at `path` can have one: a note, and none of Kushi's own files. */
export const hasHistory = (path: NotePath): boolean => isNote(path) && !path.startsWith(".kushi/");

/** What of a note's change history is looked at. */
export type HistorySearch = {
  /** The ID of a version: its writing session (一次寫作) is looked at. Absent, the newest, and in the phone layout the list. */
  readonly version?: string;
  /** That version by itself, not its session. */
  readonly alone?: true;
  /**
   * In place of a version: the one that holds what was saved by this device
   * or key (`by`, its ID) at this time (`saved`, in milliseconds), as an
   * entry of the activity log (活動紀錄) has it.
   */
  readonly by?: string;
  readonly saved?: number;
  /** Compared with the note as it is now (和現在比), not with what was before. */
  readonly against?: "now";
};

/** What of `raw`, the search of an address or the params of a pane, is a change history's. */
export const historySearchOf = (raw: Readonly<Record<string, unknown>>): HistorySearch => {
  const { version, alone, against } = raw;
  const by = typeof raw["by"] === "number" ? String(raw["by"]) : raw["by"];
  const saved = Number(raw["saved"]);
  // An ID of digits alone is a number in an address typed by hand.
  const id = typeof version === "number" ? String(version) : version;
  return {
    ...(typeof id === "string" ? { version: id } : {}),
    ...(typeof id === "string" && (alone === true || alone === "true") ? { alone: true } : {}),
    ...(typeof by === "string" && Number.isSafeInteger(saved) ? { by, saved } : {}),
    ...(against === "now" ? { against } : {}),
  };
};

/** The change history of the note at `path`, with `search` of it looked at. */
export const historyAt = (path: string, search: HistorySearch = {}): PaneItem => {
  const params = Object.fromEntries(
    Object.entries(search).map(([name, value]) => [name, String(value)] as const),
  );
  return {
    kind: "history",
    path,
    ...(Object.keys(params).length === 0 ? {} : { params }),
  };
};

/** Whether `item` is a version looked at, which the phone layout has on a page of its own, after the list. */
export const isVersionShown = (item: PaneItem): boolean => {
  if (item.kind !== "history") return false;
  const { version, by } = historySearchOf(item.params ?? {});
  return version !== undefined || by !== undefined;
};
