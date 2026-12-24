/** What the address names, for what is outside the routes' own pages: a note, or a folder. */
import { type AnyRouter, useMatch } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";
import { foldersTo, type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { Moves } from "../vault/moves.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/** The path the address `/n/<path>` names, if any: a note's, or another file's. */
export const useFileAddress = (): NotePath | undefined => {
  const raw = useMatch({
    from: "/_note/n/$",
    shouldThrow: false,
    select: ({ params: { _splat: path = "" } }) => path,
  });
  return match(parseNotePath(raw ?? ""), {
    Ok: ({ value }): NotePath | undefined => value,
    Err: () => undefined,
  });
};

/**
 * The path in the address `/n/<path>` at this moment, as it is there, for
 * what runs outside rendering; undefined at any other address.
 */
export const noteAddressNow = (router: AnyRouter): string | undefined => {
  // The router's types do not know the parameters of a route inside a layout route (`_note.tsx`).
  const matched: unknown = router.matchRoute({ to: "/n/$" });
  const path = isRecord(matched) ? matched["_splat"] : undefined;
  return typeof path === "string" ? path : undefined;
};

/** The day the address `/day/<day>` names, if any. */
export const useDayAddress = (): Day | undefined => {
  const day = useMatch({
    from: "/_note/day/$day",
    shouldThrow: false,
    select: ({ params }) => params.day,
  });
  return day !== undefined && isDay(day) ? day : undefined;
};

/** The folder the address `/f/<path>` names (目錄頁, docs/design-system.md). */
export type FolderAddress =
  /** The root when `folder` is undefined. Until the vault is first listed, any folder is taken to be there. */
  | { readonly _tag: "There"; readonly folder: NotePath | undefined }
  /** The vault has no such folder; `above` is the closest one above it there is, the root when undefined. */
  | { readonly _tag: "Gone"; readonly above: NotePath | undefined };

/**
 * The folder the address names, or undefined at any other address. A folder
 * no longer there that Kushi moved (`moves`) is found where it is now, from
 * the very listing that no longer has it at its old path.
 */
export const useFolderAddress = (moves: Moves): FolderAddress | undefined => {
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const raw = useMatch({
    from: "/f/$",
    shouldThrow: false,
    select: ({ params: { _splat: path = "" } }) => path,
  });
  if (raw === undefined) return undefined;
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
