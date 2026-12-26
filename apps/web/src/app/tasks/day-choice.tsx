import { type ReactNode, useId, useRef, useState } from "react";
import { type Day, quickDays } from "@kushi/core/core/tasks/index.ts";
import { MenuList, type MenuListItem } from "../shell/menu-list.tsx";
import { useMenuButton } from "../shell/use-menu-button.ts";
import { DayField } from "./day-field.tsx";
import { monthAndDay, quickDayName } from "../days/day-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What a choice of day needs to know, wherever it is shown. */
type DayChoiceProps = {
  readonly today: Day;
  /** The day now; null while there is none. */
  readonly day: Day | null;
  /** A day was chosen, or null: 不排日期. */
  readonly onChoose: (day: Day | null) => void;
};

/** An item of the choice of a day, and what it does. */
export type DayMenuItem = MenuListItem & { readonly run: () => void };

/** What names a menu: the id of the button that opens it, or a name of its own. */
type MenuName = { readonly labelledBy: string } | { readonly label: string };

/** A menu of days, in a popover, one item of which puts a date field in the menu's place. */
export const DayMenu = (props: {
  readonly name: MenuName;
  /** The items; one that runs nothing, 選日期…, opens the date field. */
  readonly groups: readonly (readonly (MenuListItem & Partial<DayMenuItem>)[])[];
  /** The date field, with the browser's calendar opened too when a click asked for it. */
  readonly renderField: (withCalendar: boolean) => ReactNode;
}) => {
  const [picking, setPicking] = useState<{ readonly withCalendar: boolean }>();
  const byPointer = useRef(false);
  if (picking !== undefined) return props.renderField(picking.withCalendar);
  return (
    <div
      onClickCapture={(event) => {
        // A click made by a key counts no presses.
        byPointer.current = event.detail > 0;
      }}
    >
      <MenuList
        groups={props.groups}
        {...props.name}
        onChoose={({ run }) => {
          if (run === undefined) setPicking({ withCalendar: byPointer.current });
          else run();
        }}
      />
    </div>
  );
};

/**
 * The choice of a day (改期的選單, TaskPage in docs/design-system.md), in a
 * popover: 今天, 明天, 下週一, 選日期… and 不排日期.
 * 選日期… puts a date field (`DayField`) in the menu's place.
 */
export const DayChoice = (
  props: DayChoiceProps & {
    /** Why no day can be chosen now; absent while one can. */
    readonly off?: string | undefined;
    /** Items after the days, a separator before them. */
    readonly more?: readonly DayMenuItem[];
  } & MenuName,
) => {
  const { today, day, onChoose, off, more = [] } = props;
  const groups = [
    [
      ...quickDays(today).map((quick) => ({
        label: quickDayName(quick.name),
        value: monthAndDay(quick.day),
        off,
        run: () => onChoose(quick.day),
      })),
      {
        label: t(tasksMessages.chooseDate),
        off,
      },
    ],
    [{ label: t(tasksMessages.noDate), off, run: () => onChoose(null) }],
    more,
  ];
  return (
    <DayMenu
      name={"label" in props ? { label: props.label } : { labelledBy: props.labelledBy }}
      groups={groups}
      renderField={(withCalendar) => <DayField {...{ today, day, onChoose, withCalendar }} />}
    />
  );
};

/** A button with a day on it that opens a choice of another. */
type DayButtonProps = {
  /** The button's id, for who has to find it again. */
  readonly id?: string | undefined;
  readonly className: string;
  /** The button's accessible name. */
  readonly label: string;
  /** What the button shows. */
  readonly children: ReactNode;
};

/** A button that opens the choice of a day, in a popover. The phone layout has the days in a task's Bottom Sheet instead (`SheetDays`). */
export const DayButton = (props: DayChoiceProps & DayButtonProps) => {
  const { today, day, onChoose, ...button } = props;
  return (
    <DayMenuButton
      {...button}
      renderMenu={({ labelledBy, close }) => (
        <DayChoice
          today={today}
          day={day}
          labelledBy={labelledBy}
          onChoose={(chosen) => {
            onChoose(chosen);
            close();
          }}
        />
      )}
    />
  );
};

/** A button that opens a menu of days in a popover. */
export const DayMenuButton = (
  props: DayButtonProps & {
    readonly renderMenu: (menu: {
      readonly labelledBy: string;
      readonly close: () => void;
    }) => ReactNode;
  },
) => {
  const ownId = useId();
  const id = props.id ?? ownId;
  const { open, close, buttonProps, menuProps } = useMenuButton();
  return (
    <>
      <button
        type="button"
        id={id}
        className={props.className}
        aria-label={props.label}
        {...buttonProps}
      >
        {props.children}
      </button>
      <div {...menuProps} className="menu day-menu">
        {open && props.renderMenu({ labelledBy: id, close })}
      </div>
    </>
  );
};
