/**
 * The commands of Kushi, all registered here (命令 in GLOSSARY.md,
 * docs/keyboard-shortcuts.md): what the command palette lists and what the
 * shortcuts run. Only commands are registered: arrows, Home, End, Enter,
 * Escape and Tab moving or confirming in a list or in text follow their
 * component's own pattern and stay with it.
 *
 * What a command is called, what it does, and whether it can be done now, is
 * the app's: a command is listed in the command palette and runs on its shortcut only
 * where the app gives it an action.
 */
import type { Shortcut } from "./shortcuts.ts";

export type Command = {
  /** Its keyboard shortcut; a command may have none. */
  readonly shortcut?: Shortcut;
};

/** `+`, with Shift and without, and the number pad's. */
const ZOOM_IN = [
  { code: "Equal" },
  { shift: true, code: "Equal" },
  { code: "NumpadAdd" },
] as const satisfies Shortcut["keys"]["other"];

const ZOOM_OUT = [
  { code: "Minus" },
  { code: "NumpadSubtract" },
] as const satisfies Shortcut["keys"]["other"];

/**
 * Every command, by its name, in the order the command palette lists them
 * after the frequent ones (常用的命令, `findCommands`).
 * The names are the keys users will customise shortcuts by, so a name once
 * given is never changed.
 */
export const commands = {
  toggleSidebar: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, shift: true, code: "Backslash" }],
        other: [{ command: true, shift: true, code: "Backslash" }],
      },
    },
  },
  quickSwitcher: {
    shortcut: {
      scope: "global",
      keys: { apple: [{ command: true, key: "o" }], other: [{ command: true, key: "o" }] },
    },
  },
  commandPalette: {
    shortcut: {
      scope: "global",
      keys: { apple: [{ command: true, key: "p" }], other: [{ command: true, key: "p" }] },
    },
  },
  // The sidebar's ＋ 新增筆記.
  newNote: {},
  // In the folder 新增筆記 makes a note in; not on a phone, which only shows canvases.
  newCanvas: {},
  // 快速新增 (Quick Add): a box over whatever is on screen.
  newTask: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, shift: true, key: "k" }],
        other: [{ command: true, shift: true, key: "k" }],
      },
    },
  },
  // The sidebar's 今天: opens today's daily note, or the day while it has none.
  today: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, shift: true, key: "d" }],
        other: [{ command: true, shift: true, key: "d" }],
      },
    },
  },
  // The sidebar's 任務: opens the task page.
  tasks: {},
  // 一週, the week it is.
  week: {},
  // 一個月, the month it is.
  month: {},
  // The folders, on a page of their own: a phone's. A computer has the file tree (目錄樹).
  browseFolders: {},
  // Of the open vault, or the app. The vault menu (筆記庫選單) has 活動紀錄 to 設定,
  // in this order; the rest are on the settings page too.
  offlineAccess: {},
  activityLog: {},
  // Where the vault's server has a trash (垃圾桶) the app can show.
  trash: {},
  switchVault: {},
  markProblem: {},
  settings: {},
  toggleTheme: {},
  version: {},
  // Of the file the pane in use has open: its row in the sidebar's file tree (目錄樹).
  showInFileTree: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, shift: true, key: "j" }],
        other: [{ command: true, shift: true, key: "j" }],
      },
    },
  },
  // The note open's, in the top bar's ⋯ (這篇筆記的選單).
  renameNote: {},
  // In its place for a note with a title of its own (筆記標題), which is not the name of its file.
  editNoteTitle: {},
  renameNoteFile: {},
  moveNote: {},
  // Where the vault's server tells what the change history (修改紀錄) needs.
  changeHistory: {},
  deleteNote: {},
  // Where the vault's server publishes notes (發布), until the note is.
  publishNote: {},
  // From then on, in its place (更新).
  updateArticle: {},
  // And takes that down again (取消發布).
  unpublishArticle: {},
  // While a heading or a list item in it can fold (收合): every heading, and all of them open again.
  foldAll: {},
  unfoldAll: {},
  // The list item or the heading the caret is in.
  foldSection: {},
  // Marks the words that come back in the note (重複的字詞), and run again no longer does. In no menu of a computer.
  repeatedWords: {},
  // The checkbox or task line the caret is on: opens the choice of a day (#500).
  lineTask: {
    shortcut: {
      scope: "editor",
      keys: {
        apple: [{ command: true, code: "Enter" }],
        other: [{ command: true, code: "Enter" }],
      },
    },
  },
  // The pane (窗格) in use.
  splitRight: {},
  // While there are several panes, those hidden too.
  nextPane: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, shift: true, key: "e" }],
        other: [{ command: true, shift: true, key: "e" }],
      },
    },
  },
  previousPane: {},
  closePane: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, shift: true, key: "x" }],
        other: [{ command: true, shift: true, key: "x" }],
      },
    },
  },
  // The canvas's (白板) open, once it has something on it: a box to find a card by name.
  findCard: {
    shortcut: {
      scope: "global",
      keys: { apple: [{ command: true, key: "f" }], other: [{ command: true, key: "f" }] },
    },
  },
  // Where the canvas may be edited: in the middle of what is in sight.
  addNote: {},
  addTextCard: {},
  addGroup: {},
  // Of what is selected on it, as the toolbar and the menu above it have them.
  connectSelected: {},
  groupSelected: {},
  selectionMenu: {},
  // After the note's commands, last of what the palette lists (#291 story 23).
  print: {},
  // Kept for the shortcut list, which is not made yet.
  showShortcuts: {
    shortcut: {
      scope: "global",
      keys: {
        apple: [{ command: true, code: "Slash" }],
        other: [{ command: true, code: "Slash" }],
      },
    },
  },
  undo: {
    shortcut: {
      scope: "editor",
      keys: { apple: [{ command: true, key: "z" }], other: [{ command: true, key: "z" }] },
    },
  },
  redo: {
    shortcut: {
      scope: "editor",
      keys: {
        apple: [{ command: true, shift: true, key: "z" }],
        other: [
          { command: true, shift: true, key: "z" },
          { command: true, key: "y" },
        ],
      },
    },
  },
  selectAll: {
    shortcut: {
      scope: "editor",
      keys: { apple: [{ command: true, key: "a" }], other: [{ command: true, key: "a" }] },
    },
  },
  renameEntry: {
    shortcut: {
      scope: { component: "sidebar" },
      keys: { apple: [{ code: "F2" }], other: [{ code: "F2" }] },
    },
  },
  deleteEntry: {
    shortcut: {
      scope: { component: "sidebar" },
      keys: { apple: [{ command: true, code: "Backspace" }], other: [{ code: "Delete" }] },
    },
  },
  // A canvas's (白板), where 復原, 重做 and 全選 are too, outside of any text; the rest as its buttons do.
  removeFromCanvas: {
    shortcut: {
      scope: { component: "canvas" },
      keys: {
        apple: [{ code: "Backspace" }, { code: "Delete" }],
        other: [{ code: "Delete" }, { code: "Backspace" }],
      },
    },
  },
  zoomIn: {
    shortcut: {
      scope: { component: "canvas" },
      keys: { apple: ZOOM_IN, other: ZOOM_IN },
    },
  },
  zoomOut: {
    shortcut: {
      scope: { component: "canvas" },
      keys: { apple: ZOOM_OUT, other: ZOOM_OUT },
    },
  },
  zoomToFit: {
    shortcut: {
      scope: { component: "canvas" },
      keys: {
        apple: [{ shift: true, code: "Digit1" }],
        other: [{ shift: true, code: "Digit1" }],
      },
    },
  },
} as const satisfies Record<string, Command>;

export type CommandName = keyof typeof commands;

const registry: Readonly<Record<CommandName, Command>> = commands;

/** Whether `name` is a command's. */
export const isCommandName = (name: string): name is CommandName => Object.hasOwn(commands, name);

/** Every command's name, in the order of the registry. */
export const commandNames: readonly CommandName[] = Object.keys(commands).filter(isCommandName);

/** A command's shortcut, undefined when it has none. */
export const shortcutOf = (command: CommandName): Shortcut | undefined =>
  registry[command].shortcut;

/** The shortcut of every command that has one, by command name. */
export const commandShortcuts: Readonly<Partial<Record<CommandName, Shortcut>>> =
  Object.fromEntries(
    commandNames.flatMap((command) => {
      const shortcut = shortcutOf(command);
      return shortcut === undefined ? [] : [[command, shortcut]];
    }),
  );
