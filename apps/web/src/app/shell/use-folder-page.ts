import { useNavigate, useRouteContext, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { inUse, type PaneItem, shownIn } from "@kushi/core/core/panes/index.ts";
import { folderOf, isNote, isWithin, type NotePath } from "@kushi/core/core/vault/index.ts";
import type { FolderTrail } from "../vault/folder-page.tsx";
import { fileOf, usePanes } from "../panes/panes.tsx";
import { useFolderAddress } from "./folder-address.ts";

/**
 * The folder the pane in use is at (`/f/…`), which the phone layout has a page
 * for (目錄頁, MobileShell in docs/design-system.md) and a computer opens the
 * file tree at: where it is, and the ways off its page.
 */
export const useFolderPage = (
  /** What the pane in use shows. */
  item: PaneItem,
) => {
  const navigate = useNavigate();
  const router = useRouter();
  const { listEntry } = useRouteContext({ from: "__root__" });
  const panes = usePanes();
  const address = useFolderAddress(item);
  const file = fileOf(item);
  const note = file !== undefined && isNote(file) ? file : undefined;
  const folder = address?._tag === "There" ? address.folder : undefined;
  const trail = useRef<FolderTrail>({ last: undefined, scrolled: new Map() });
  useEffect(() => {
    trail.current.last = note ?? folder;
  }, [note, folder]);
  // Moved in Kushi, the folder's address follows it, once it is listed there.
  useEffect(() => {
    if (folder === undefined) return;
    if (item.kind !== "folder" || item.path === folder) return;
    void navigate({ to: "/f/$", params: { _splat: folder }, replace: true });
  }, [folder, item, navigate]);

  /** Goes up to the page of the folder `to`, the root when undefined. */
  const goUpTo = (to: NotePath | undefined) =>
    listEntry.goUpTo(router.buildLocation({ to: "/f/$", params: { _splat: to ?? "" } }).href);
  const above = address?._tag === "Gone" ? address.above : folder && folderOf(folder);
  const atTop = address?._tag === "There" && folder === undefined;

  return {
    /** Undefined at any other address. */
    address,
    /** The folder, wherever it was moved to; undefined for the root, and with none. */
    folder,
    trail,
    /** Up one folder; undefined at the root, which has only the list above it. */
    goUp: atTop ? undefined : () => goUpTo(above),
    /** The folder shown, deleted from its page: goes up, unless another page was opened meanwhile. */
    leaveDeleted: (deleted: NotePath) => {
      const now = shownIn(inUse(panes.now()));
      if (now.kind !== "folder" || !isWithin(now.path, deleted)) return;
      // Its row is still listed above, but is about to go.
      trail.current.last = undefined;
      goUpTo(folderOf(deleted));
    },
  } as const;
};
