import { type ComponentType, Fragment, useId } from "react";
import { moveFocus } from "./menu.ts";

/** One item of a Menu (docs/design-system.md). Items are verbs. */
export type MenuListItem = {
  readonly label: string;
  /** What is drawn before a command where the menu has icons (`withIcons`), which is not read out. */
  readonly icon?: ComponentType | undefined;
  /** A key that does the same, shown after the label. */
  readonly shortcut?: string | undefined;
  /** The date of a day, say, said after the label. */
  readonly value?: string;
  /** Why it is off now (offline, say); absent while it can be chosen. */
  readonly off?: string | undefined;
  /** Of a few items of which one is chosen, whether it is this one. */
  readonly checked?: boolean;
  /** In the danger colour: deleting. */
  readonly danger?: boolean;
  /** It has the focus now, which then goes with the mouse too: for a menu that shows what the item would do. */
  readonly onPoint?: () => void;
};

/** Items that belong together, under a heading where what they are is not plain. */
export type MenuListGroup<Item> =
  | readonly Item[]
  | { readonly heading: string; readonly items: readonly Item[] };

const isHeaded = <Item,>(
  group: MenuListGroup<Item>,
): group is Exclude<MenuListGroup<Item>, readonly Item[]> => "heading" in group;

/**
 * What every Menu shows (docs/design-system.md): its items in groups, a
 * separator between two groups and none for an empty group, and under them
 * why the items that are off are off. An item that is off is still listed
 * and focusable, `aria-disabled`, and choosing it does nothing; each reason
 * is written once, and read out with every item it holds back.
 */
export const MenuList = <Item extends MenuListItem>(
  props: {
    readonly groups: readonly MenuListGroup<Item>[];
    /** An item that is not off was chosen. */
    readonly onChoose: (item: Item) => void;
    /** Draws the items' icons: in the phone layout's Bottom Sheet, never in a computer's menu. */
    readonly withIcons?: boolean;
  } & (
    | {
        /** The menu's accessible name. */
        readonly label: string;
      }
    | {
        /** The id of what names the menu: the button that opens it. */
        readonly labelledBy: string;
      }
  ),
) => {
  const groups = props.groups
    .map((group) => (isHeaded(group) ? group : { heading: undefined, items: group }))
    .filter(({ items }) => items.length > 0);
  const reasons = [
    ...new Set(groups.flatMap(({ items }) => items.flatMap((item) => item.off ?? []))),
  ];
  const idPrefix = useId();
  const reasonId = (reason: string) => `${idPrefix}-${reasons.indexOf(reason)}`;

  const menuItem = (item: Item) => (
    <button
      type="button"
      className="menu-item"
      role={item.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={item.checked}
      data-tone={item.danger === true ? "danger" : undefined}
      // Still focusable, so the reason is read out with it.
      aria-disabled={item.off === undefined ? undefined : true}
      aria-describedby={item.off === undefined ? undefined : reasonId(item.off)}
      onFocus={item.onPoint}
      onPointerMove={
        item.onPoint &&
        (({ currentTarget }) => {
          if (document.activeElement !== currentTarget) currentTarget.focus();
        })
      }
      onClick={() => {
        if (item.off === undefined) props.onChoose(item);
      }}
    >
      {props.withIcons === true && item.icon !== undefined && (
        <span className="menu-icon">
          <item.icon />
        </span>
      )}
      {item.label}
      {item.value !== undefined && (
        <>
          {" "}
          <span className="menu-value">{item.value}</span>
        </>
      )}
      {item.shortcut !== undefined && item.shortcut !== "" && (
        <span className="menu-shortcut">{item.shortcut}</span>
      )}
    </button>
  );

  return (
    <>
      <div
        focusgroup="menu nomemory"
        role="menu"
        aria-label={"label" in props ? props.label : undefined}
        aria-labelledby={"labelledBy" in props ? props.labelledBy : undefined}
        onKeyDown={moveFocus}
      >
        {groups.map(({ heading, items }, index) => {
          // Two may be called the same: notes in two folders.
          const listed = items.map((item, at) => (
            <Fragment key={`${item.label} ${at}`}>{menuItem(item)}</Fragment>
          ));
          return (
            // Groups have no identity of their own; their place is fixed.
            <Fragment key={index}>
              {index > 0 && <hr className="menu-separator" aria-hidden="true" />}
              {heading === undefined ? (
                listed
              ) : (
                <div role="group" aria-label={heading}>
                  <p className="menu-heading" aria-hidden="true">
                    {heading}
                  </p>
                  {listed}
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
      {reasons.map((reason) => (
        <p key={reason} id={reasonId(reason)} className="menu-note">
          {reason}
        </p>
      ))}
    </>
  );
};
