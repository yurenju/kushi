/** The trash page (垃圾桶) as a pane has it: its list, or one deleted file, which has an address of its own. */
import type { PaneItem } from "@kushi/core/core/panes/index.ts";

/** The trash page, its list, or the deleted file `id` in it. */
export const trashPageAt = (id: string | undefined): PaneItem => ({
  kind: "trash",
  ...(id === undefined ? {} : { params: { file: id } }),
});

/** The ID of the deleted file `item` shows; undefined for the list, and for anything else. */
export const trashedShownIn = (item: PaneItem): string | undefined =>
  item.kind === "trash" ? item.params?.["file"] : undefined;
