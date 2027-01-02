/** The menu of an image in a note (右鍵選單): 轉成 WebP…, and 刪除圖片…. */
import { type MouseEvent, type ReactNode, useState } from "react";
import { becomesWebp } from "@kushi/core/core/images/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import {
  type MenuGroup,
  type MenuPoint,
  PointMenu,
  useMenuOnRelease,
} from "../shell/point-menu.tsx";
import { ConvertDialog } from "./convert-dialog.tsx";
import { convertingMessages } from "./converting.messages.ts";
import { entryMenuMessages } from "./entry-menu.messages.ts";
import { type ImageFound, useImageAt, useImageDeletion } from "./image-deletion.tsx";
import { type RenamingOffNow, useWhyRenamingOff } from "./remote-status.ts";
import { deletingImageMessages } from "./deleting-image.messages.ts";
import { useToWebp } from "./to-webp.ts";

const OFF = {
  offline: convertingMessages.offline,
  firstSync: convertingMessages.firstSync,
  unsynced: convertingMessages.unsynced,
  unsyncedInside: convertingMessages.unsynced,
  underWay: entryMenuMessages.underWay,
} as const satisfies Record<RenamingOffNow, unknown>;

/**
 * The menu of the images in the note at `path`, and of the boxes that stand
 * for those not shown. Anywhere else, and in the phone layout, where a tap
 * enlarges them, `onContextMenu` leaves the browser's own menu to come.
 * `refocus` gives the focus back to the note once the menu or the dialog
 * closes.
 */
export const useNoteImageMenu = (
  path: NotePath | undefined,
  refocus: () => void,
): {
  readonly onContextMenu: (event: MouseEvent<HTMLElement>) => void;
  readonly overlays: ReactNode;
} => {
  const whyOff = useWhyRenamingOff();
  const imageAt = useImageAt(path);
  const toWebp = useToWebp();
  const onRelease = useMenuOnRelease();
  const [menu, setMenu] = useState<(MenuPoint & { readonly found: ImageFound }) | undefined>();
  const [converting, setConverting] = useState<NotePath | undefined>();
  const removal = useImageDeletion(refocus);

  const groupsFor = ({ image, shown, isComing }: ImageFound): readonly MenuGroup[] => {
    const { file } = image;
    const off = file && whyOff(file);
    const converts =
      file !== undefined &&
      !isComing &&
      shown.element !== undefined &&
      becomesWebp(file) &&
      toWebp.isOffered();
    return [
      converts
        ? [
            {
              label: t(convertingMessages.item),
              off: off && t(OFF[off]),
              choose: () => {
                setMenu(undefined);
                setConverting(file);
              },
            },
          ]
        : [],
      [
        {
          label: t(deletingImageMessages.item),
          danger: true,
          off: isComing
            ? t(deletingImageMessages.stillStoring)
            : off === "underWay"
              ? t(entryMenuMessages.underWay)
              : undefined,
          choose: () => {
            setMenu(undefined);
            removal.ask(image);
          },
        },
      ],
    ];
  };

  return {
    onContextMenu: (event) => {
      if (inPhoneLayout() || !(event.target instanceof Element)) return;
      const found = imageAt(event.currentTarget, event.target);
      if (found === undefined) return;
      event.preventDefault();
      const at = { x: event.clientX, y: event.clientY, found };
      onRelease(event.buttons, () => setMenu(at));
    },
    overlays: (
      <>
        <PointMenu
          at={menu}
          label={t(deletingImageMessages.menu)}
          groups={menu === undefined ? [] : groupsFor(menu.found)}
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
        {removal.dialog}
      </>
    ),
  };
};
