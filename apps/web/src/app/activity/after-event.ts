// What becomes of a path by what the activity log (活動紀錄) says happened after.
import { isWithin, movedAlong, type NotePath } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import type { ActivityEvent } from "@kushi/core/sync/protocol.ts";

/** Where what is at `path` is after `event`; undefined when it is gone, or something else took its place. */
export const after = (path: NotePath, event: ActivityEvent): NotePath | undefined => {
  switch (event.type) {
    case "moveFile":
    case "moveFolder":
      if (isWithin(path, event.from)) return movedAlong(path, event.from, event.to);
      return path === event.to ? undefined : path;
    case "delete":
      return isWithin(path, event.path) ? undefined : path;
    case "create":
    case "conflictCopy":
      return path === event.path ? undefined : path;
    case "write":
    case "unsynced":
    case "resolved":
    case "imported":
      return path;
    default:
      return unreachable(event);
  }
};

/** Kushi's own files move only by what it does itself. */
export const isKushis = (path: NotePath): boolean => path.startsWith(".kushi/");
