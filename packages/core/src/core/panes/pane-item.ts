import { unreachable } from "../../lib/result/index.ts";

/**
 * What a thing is shown with besides what it is, such as the task page's
 * query: kept with the layout and written with it as it is, so that a new
 * one needs no new format.
 */
export type ItemParams = Readonly<Record<string, string>>;

/** One thing the main area can show, in a pane (窗格). */
export type PaneItem = (
  | {
      /** A note, a canvas (白板), or whatever else an address names as a file; it may not be there, nor be a path at all. */
      readonly kind: "file";
      readonly path: string;
    }
  | {
      /** A folder's own address, `path` empty for the root: the folder page (目錄頁) in the phone layout. */
      readonly kind: "folder";
      readonly path: string;
    }
  | {
      /** The change history (修改紀錄) of the note at `path`; what of it is looked at is in the params. */
      readonly kind: "history";
      readonly path: string;
    }
  | {
      /** A day with no daily note yet; `day` may be no day at all. */
      readonly kind: "day";
      readonly day: string;
    }
  | {
      /** 一週, the week `day` is in; `day` may be no day at all. */
      readonly kind: "week";
      readonly day: string;
    }
  | {
      /** 一個月, as `YYYY-MM`; `month` may be no month at all. The day chosen in it is a param (`day`). */
      readonly kind: "month";
      readonly month: string;
    }
  | {
      /**
       * `start`: nothing is chosen yet. `notFound`: an address of nothing in Kushi.
       * The deleted file seen in the trash (垃圾桶) is a param (`file`), by its ID.
       */
      readonly kind: "tasks" | "settings" | "activity" | "trash" | "start" | "notFound";
    }
) & { readonly params?: ItemParams };

const sameParams = (a: ItemParams = {}, b: ItemParams = {}): boolean => {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
};

/** What it is a kind of, told apart from others of its kind: a path, a day or a month. */
const nameOfItem = (item: PaneItem): string => {
  switch (item.kind) {
    case "file":
    case "folder":
    case "history":
      return item.path;
    case "day":
    case "week":
      return item.day;
    case "month":
      return item.month;
    case "tasks":
    case "settings":
    case "activity":
    case "trash":
    case "start":
    case "notFound":
      return "";
    default:
      return unreachable(item);
  }
};

/** Whether `a` and `b` are the same thing, shown with the same. */
export const sameItem = (a: PaneItem, b: PaneItem): boolean =>
  a === b ||
  (a.kind === b.kind && nameOfItem(a) === nameOfItem(b) && sameParams(a.params, b.params));

/** Whether 向右分割 is offered on it: not what is on the way to something, a folder's address say. */
export const canSplitRight = ({ kind }: PaneItem): boolean =>
  kind !== "folder" && kind !== "start" && kind !== "notFound";
