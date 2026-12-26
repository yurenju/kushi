import { Link } from "@tanstack/react-router";
import type { ComponentProps, MouseEvent } from "react";
import { inUse, type PaneItem, sameItem, shownIn } from "@kushi/core/core/panes/index.ts";
import { isCommandShiftOnly } from "../../editor/view/index.ts";
import { addressOf } from "./pane-address.ts";
import { isOnTaskPage, useOpening, usePanes } from "./panes.tsx";

/**
 * A link to `item`, on its own address: opens it in the pane (窗格) the link
 * is in, the one in use from outside them, whether or not another shows it
 * too; or beside, by a click with Ctrl+Shift (⌘⇧).
 */
export const PaneLink = (
  props: Omit<ComponentProps<"a">, "href" | "target"> & { readonly item: PaneItem },
) => {
  const { item, onClick, ...rest } = props;
  const opening = useOpening();
  const panes = usePanes();
  const onPress = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0) return;
    if (isCommandShiftOnly(event)) {
      event.preventDefault();
      opening.openBeside(item);
      return;
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // The task page, whatever it is shown with, stays as it is.
    if (item.kind === "tasks" && item.params === undefined && isOnTaskPage(panes.now())) {
      event.preventDefault();
      return;
    }
    // Pressed where it is already, the router has it as any link to the page it is on.
    if (sameItem(shownIn(inUse(panes.now())), item)) return;
    event.preventDefault();
    opening.open(item);
  };
  return <Link {...addressOf(item)} {...rest} onClick={onPress} />;
};
