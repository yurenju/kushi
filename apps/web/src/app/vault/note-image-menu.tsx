/** The menu of an image in a note (右鍵選單): 轉成 WebP…. */
import { type MouseEvent, type ReactNode, useState } from "react";
import { becomesWebp } from "@kushi/core/core/images/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { imageShownAt } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { type MenuPoint, PointMenu, useMenuOnRelease } from "../shell/point-menu.tsx";
import { ConvertDialog } from "./convert-dialog.tsx";
import { convertingMessages } from "./converting.messages.ts";
import { entryMenuMessages } from "./entry-menu.messages.ts";
import { type RenamingOffNow, useWhyRenamingOff } from "./remote-status.ts";
import { useToWebp } from "./to-webp.ts";
import { useVaultListing } from "./vault-listing.ts";

const OFF = {
  offline: convertingMessages.offline,
  firstSync: convertingMessages.firstSync,
  unsynced: convertingMessages.unsynced,
  unsyncedInside: convertingMessages.unsynced,
  underWay: entryMenuMessages.underWay,
} as const satisfies Record<RenamingOffNow, unknown>;

/**
 * The menu of the images in the note at `path`. Where nothing in it could be
 * done, `onContextMenu` leaves the browser's own menu to come. `refocus`
 * gives the focus back to the note once the menu or the dialog closes.
 */
export const useNoteImageMenu = (
  path: NotePath | undefined,
  refocus: () => void,
): { readonly onContextMenu: (event: MouseEvent) => void; readonly overlays: ReactNode } => {
  const whyOff = useWhyRenamingOff();
  const listing = useVaultListing();
  const toWebp = useToWebp();
  const onRelease = useMenuOnRelease();
  const [menu, setMenu] = useState<(MenuPoint & { readonly image: NotePath }) | undefined>();
  const [converting, setConverting] = useState<NotePath | undefined>();
  const off = menu && whyOff(menu.image);
  return {
    onContextMenu: (event) => {
      const files = listing.files();
      if (path === undefined || files === undefined || !(event.target instanceof Element)) return;
      const image = imageShownAt(event.target, files, path);
      if (image === undefined || !becomesWebp(image) || !toWebp.isOffered()) return;
      event.preventDefault();
      const at = { x: event.clientX, y: event.clientY, image };
      onRelease(event.buttons, () => setMenu(at));
    },
    overlays: (
      <>
        <PointMenu
          at={menu}
          label={t(convertingMessages.menu)}
          groups={
            menu === undefined
              ? []
              : [
                  [
                    {
                      label: t(convertingMessages.item),
                      off: off && t(OFF[off]),
                      choose: () => {
                        setMenu(undefined);
                        setConverting(menu.image);
                      },
                    },
                  ],
                ]
          }
          onClose={() => {
            setMenu(undefined);
            refocus();
          }}
        />
        {converting !== undefined && (
          <ConvertDialog
            path={converting}
            note={path}
            onEnd={() => {
              setConverting(undefined);
              refocus();
            }}
          />
        )}
      </>
    ),
  };
};
