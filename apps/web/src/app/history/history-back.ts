import { useRouteContext, useRouter } from "@tanstack/react-router";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { historyAt, isVersionShown } from "../panes/history-item.ts";
import { addressOf } from "../panes/pane-address.ts";

/**
 * Where ‹ leads in the phone layout from the change history (修改紀錄) of a
 * note: from a version to where it was opened, the list for most, and from
 * the list to the note.
 */
export const useHistoryBack = (): ((item: PaneItem & { readonly kind: "history" }) => void) => {
  const router = useRouter();
  const { listEntry } = useRouteContext({ from: "__root__" });
  return (item) => {
    const up: PaneItem = isVersionShown(item)
      ? historyAt(item.path)
      : { kind: "file", path: item.path };
    listEntry.goBackOr(router.buildLocation(addressOf(up)).href);
  };
};
