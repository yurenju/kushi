import { type MouseEvent, useEffect, useRef } from "react";
import { itemsIn } from "./menu.ts";
import { MenuList, type MenuListItem } from "./menu-list.tsx";

/** One item of the menu (`MenuListItem`). */
export type MenuItem = MenuListItem & {
  /**
   * Whether focus goes back to where the menu was opened once it is chosen:
   * it opens nothing here (a page in another tab). Otherwise focus goes to
   * what it opens.
   */
  readonly refocus?: boolean;
  readonly choose: () => void;
};

/** Items set apart from the other groups by a separator. */
export type MenuGroup = readonly MenuItem[];

/** A point of the viewport. */
export type MenuPoint = { readonly x: number; readonly y: number };

/**
 * Where the menu of `row` opens for a `contextmenu` event: at the pointer,
 * or from the keyboard (the menu key, Shift+F10), which has none, below the
 * row.
 */
export const menuPointFor = (event: MouseEvent, row: Element): MenuPoint => {
  if (event.button === 2) return { x: event.clientX, y: event.clientY };
  const { left, width, bottom } = row.getBoundingClientRect();
  return { x: left + width / 2, y: bottom };
};

/**
 * A menu opened at a point (右鍵選單; Menu in docs/design-system.md): at the
 * pointer, or beside what has the focus from the keyboard. Its items come in
 * groups, a separator between two groups and none for an empty group. Focus
 * goes to its first item; Esc or a click outside closes it. An item that is
 * off is still listed and focusable, its reason written once at the bottom.
 */
export const PointMenu = (props: {
  /** Where it is open: another object opens it again. */
  readonly at: MenuPoint | undefined;
  readonly label: string;
  readonly groups: readonly MenuGroup[];
  /** It closed with nothing chosen, or with an item that gives the focus back. */
  readonly onClose: () => void;
}) => {
  const { at, onClose } = props;
  const menu = useRef<HTMLDivElement>(null);
  // Choosing an item sends focus to what it opens, not back to where it came from.
  const chosen = useRef(false);

  useEffect(() => {
    const element = menu.current;
    if (at === undefined || element === null) return;
    chosen.current = false;
    element.showPopover();
    // Kept inside the viewport, as the pointer may be near its edge.
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(0, Math.min(at.x, innerWidth - width))}px`;
    element.style.top = `${Math.max(0, Math.min(at.y, innerHeight - height))}px`;
    itemsIn(element)[0]?.focus();
  }, [at]);

  return (
    <div
      ref={menu}
      className="menu entry-menu"
      popover="auto"
      onToggle={(event) => {
        if (event.newState !== "closed" || at === undefined) return;
        if (!chosen.current) onClose();
      }}
    >
      <MenuList
        groups={props.groups}
        label={props.label}
        onChoose={(item) => {
          if (at === undefined) return;
          chosen.current = item.refocus !== true;
          menu.current?.hidePopover();
          item.choose();
        }}
      />
    </div>
  );
};

/**
 * Opens a menu for a `contextmenu` event. Where that comes on pressing
 * (Firefox on Linux), releasing the button would close the menu at once: it
 * opens on release instead, while `buttons` still holds the right button.
 */
export const useMenuOnRelease = (): ((buttons: number, open: () => void) => void) => {
  const pending = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pending.current?.abort(), []);
  return (buttons, open) => {
    pending.current?.abort();
    if ((buttons & 2) === 0) {
      open();
      return;
    }
    const waiting = new AbortController();
    pending.current = waiting;
    addEventListener("pointerup", open, { once: true, signal: waiting.signal });
  };
};
