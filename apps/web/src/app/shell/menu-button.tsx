import { type ComponentType, type ReactNode, type RefObject, useId } from "react";
import { type CommandName, shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { platform } from "../../editor/view/index.ts";
import {
  ActivityIcon,
  CommandsIcon,
  DeleteIcon,
  FileIcon,
  FlagIcon,
  FoldAllIcon,
  MonthIcon,
  MoveIcon,
  NewNoteIcon,
  NewTaskIcon,
  OfflineIcon,
  PrintIcon,
  PublishIcon,
  RenameIcon,
  RepeatedWordsIcon,
  SettingsIcon,
  SplitIcon,
  SwitchIcon,
  ThemeIcon,
  UnfoldAllIcon,
  UnpublishIcon,
  VersionIcon,
  WeekIcon,
} from "../menu-icons.tsx";
import { CalendarIcon, FolderIcon, SearchIcon, TasksIcon } from "../icons.tsx";
import { BottomSheet } from "./bottom-sheet.tsx";
import type { CommandActions } from "./commands.ts";
import { MenuList, type MenuListGroup, type MenuListItem } from "./menu-list.tsx";
import { useMenuButton } from "./use-menu-button.ts";
import { useSheetButton } from "./use-sheet-button.ts";
import { commandMenuTitle } from "./command-title.ts";

/** A menu item and what it does: a command, or another action. */
export type ActionItem = MenuListItem & { readonly run?: () => void };

/** The commands in the danger colour, as deleting is in every menu. */
const DANGEROUS: ReadonlySet<CommandName> = new Set<CommandName>(["deleteNote"]);

/** The icons of the commands a phone has; a canvas (白板) is not added to there. */
const ICONS: Partial<Record<CommandName, ComponentType>> = {
  splitRight: SplitIcon,
  foldAll: FoldAllIcon,
  unfoldAll: UnfoldAllIcon,
  renameNote: RenameIcon,
  editNoteTitle: RenameIcon,
  renameNoteFile: FileIcon,
  moveNote: MoveIcon,
  publishNote: PublishIcon,
  updateArticle: PublishIcon,
  unpublishArticle: UnpublishIcon,
  print: PrintIcon,
  deleteNote: DeleteIcon,
  activityLog: ActivityIcon,
  switchVault: SwitchIcon,
  markProblem: FlagIcon,
  settings: SettingsIcon,
  commandPalette: CommandsIcon,
  newNote: NewNoteIcon,
  newTask: NewTaskIcon,
  today: CalendarIcon,
  tasks: TasksIcon,
  week: WeekIcon,
  month: MonthIcon,
  browseFolders: FolderIcon,
  offlineAccess: OfflineIcon,
  toggleTheme: ThemeIcon,
  version: VersionIcon,
  repeatedWords: RepeatedWordsIcon,
  foldSection: FoldAllIcon,
  lineTask: NewTaskIcon,
  findCard: SearchIcon,
};

/** What a Bottom Sheet has above its items: how things stand, and what can be done with it. */
export type SheetTop = {
  readonly title: string;
  readonly lines: readonly string[];
  readonly items: readonly ActionItem[];
};

/** What every menu button is given, whatever its items are. */
type MenuButtonLook = {
  /** The button, for who opens something else from an item: the focus goes back to it. */
  readonly buttonRef?: RefObject<HTMLButtonElement | null> | undefined;
  /** The button's class. */
  readonly className: string;
  /** The menu's class, besides `menu`: where it opens, for one. */
  readonly menuClassName?: string | undefined;
  /** The button's accessible name, for a button with only an icon. */
  readonly label?: string | undefined;
  /** The button's tooltip, when it is not `label`. */
  readonly title?: string | undefined;
  /** The Bottom Sheet's accessible name. */
  readonly sheetLabel: string;
  /** What the items act on, the note's name, say: the line at the top of the Bottom Sheet. */
  readonly sheetTitle?: string | undefined;
  /** What the menu says above everything else in it, in either layout; a separator is under it. */
  readonly about?: ReactNode;
  /** What the Bottom Sheet has above the items: how things stand, and what can be done with it. */
  readonly sheetTop?: SheetTop | undefined;
  /** What the button shows. */
  readonly children: ReactNode;
};

/** What a menu says above everything else in it. */
const About = (props: { readonly children: ReactNode }) => (
  <>
    <p className="menu-about">{props.children}</p>
    <hr className="menu-separator" aria-hidden="true" />
  </>
);

/** A Menu as a Bottom Sheet has it: its items with their icons, under what it is `about` and how things stand. */
export const SheetMenu = (props: {
  readonly about?: ReactNode;
  readonly top?: SheetTop | undefined;
  readonly groups: readonly MenuListGroup<ActionItem>[];
  readonly labelledBy: string;
  /** Closes the sheet, before what was chosen is done. */
  readonly close: () => void;
}) => {
  const { about, top } = props;
  return (
    <>
      {about !== undefined && <About>{about}</About>}
      {top !== undefined && (
        <p className="sheet-top">
          <strong>{top.title}</strong>
          {top.lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>
      )}
      <MenuList
        groups={[top?.items ?? [], ...props.groups]}
        labelledBy={props.labelledBy}
        onChoose={(item) => {
          props.close();
          item.run?.();
        }}
        withIcons
      />
    </>
  );
};

/**
 * A button and the Menu it opens (docs/design-system.md), with the items in
 * `groups`. The menu is a popover the button toggles: it closes on Esc, on a
 * click outside, and once an item is chosen. The phone layout has the same
 * items in a Bottom Sheet instead.
 */
export const ItemsMenuButton = (
  props: MenuButtonLook & { readonly groups: readonly (readonly ActionItem[])[] },
) => {
  const triggerId = useId();
  const { open, close, buttonProps, menuProps } = useMenuButton();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton(
    props.buttonRef,
  );
  return (
    <>
      <button
        ref={button}
        type="button"
        id={triggerId}
        className={props.className}
        aria-label={props.label}
        title={props.title ?? props.label}
        {...(inSheet ? sheetButtonProps : buttonProps)}
      >
        {props.children}
      </button>
      {inSheet ? (
        sheetOpen && (
          <BottomSheet {...sheetProps} label={props.sheetLabel} title={props.sheetTitle}>
            {(closeSheet) => (
              <SheetMenu
                about={props.about}
                top={props.sheetTop}
                groups={props.groups}
                labelledBy={triggerId}
                close={closeSheet}
              />
            )}
          </BottomSheet>
        )
      ) : (
        <div
          {...menuProps}
          className={props.menuClassName === undefined ? "menu" : `menu ${props.menuClassName}`}
        >
          {/* Found out only once it is open. */}
          {open && props.about !== undefined && <About>{props.about}</About>}
          <MenuList
            groups={props.groups}
            labelledBy={triggerId}
            onChoose={(item) => {
              // First: closing gives the focus back to the button, and what the action opens may take it, as 向右分割 does.
              close();
              // Still inside the click: opening a folder needs the user's gesture.
              item.run?.();
            }}
          />
        </div>
      )}
    </>
  );
};

/**
 * The menu item for `command`: its menu title and shortcut, running its
 * action. None where it is not there now; one that is off (`OffWithReason`)
 * is listed off.
 */
export const commandItem = (command: CommandName, actions: CommandActions): ActionItem[] => {
  const action = actions[command];
  if (action === undefined) return [];
  return [
    {
      label: commandMenuTitle(command),
      icon: ICONS[command],
      shortcut: shortcutLabel(command, platform()),
      danger: DANGEROUS.has(command),
      ...(typeof action === "function" ? { run: action } : { off: action.off }),
    },
  ];
};

/**
 * A menu button (`ItemsMenuButton`) whose items are commands from the command
 * registry, in groups: each item is the command's menu title and shortcut, and
 * runs the command's action. A command with no action now is left out, as the
 * command palette leaves it out; one that is off (`OffWithReason`) is listed
 * off, its reason under the items.
 */
export const MenuButton = (
  props: MenuButtonLook & {
    /** The commands listed, in groups, in this order, where they have an action. */
    readonly commands: readonly (readonly CommandName[])[];
    readonly actions: CommandActions;
  },
) => {
  const { commands, actions, ...look } = props;
  const groups = commands.map((group) => group.flatMap((command) => commandItem(command, actions)));
  return <ItemsMenuButton {...look} groups={groups} />;
};
