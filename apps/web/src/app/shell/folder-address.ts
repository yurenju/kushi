/** The folder an address names (`/f/<path>`), as the vault has it. */
import { useSyncExternalStore } from "react";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { foldersTo, type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { useMoves } from "../vault/moves.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/** The folder the address `/f/<path>` names (目錄頁, docs/design-system.md). */
export type FolderAddress =
  /** The root when `folder` is undefined. Until the vault is first listed, any folder is taken to be there. */
  | { readonly _tag: "There"; readonly folder: NotePath | undefined }
  /** The vault has no such folder; `above` is the closest one above it there is, the root when undefined. */
  | { readonly _tag: "Gone"; readonly above: NotePath | undefined };

/**
 * The folder a pane that shows `item` is at, or undefined for anything else.
 * A folder no longer there that Kushi moved is found where it is now, from
 * the very listing that no longer has it at its old path.
 */
export const useFolderAddress = (item: PaneItem): FolderAddress | undefined => {
  const moves = useMoves();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  if (item.kind !== "folder") return undefined;
  const { path: raw } = item;
  if (raw === "") return { _tag: "There", folder: undefined };
  return match(parseNotePath(raw), {
    Ok: ({ value: folder }): FolderAddress => {
      if (folders === undefined || folders.includes(folder)) return { _tag: "There", folder };
      const now = moves.placesOf(folder).find((path) => folders.includes(path));
      if (now !== undefined) return { _tag: "There", folder: now };
      if (listing.provisional()) return { _tag: "There", folder };
      return { _tag: "Gone", above: foldersTo(folder).findLast((path) => folders.includes(path)) };
    },
    Err: () => ({ _tag: "Gone", above: undefined }),
  });
};
