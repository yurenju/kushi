import { useId, useState, useSyncExternalStore } from "react";
import {
  hasNoteNamed,
  type LinkSuggestion,
  type VaultFiles,
  type ModifiedTimes,
} from "@kushi/core/core/links/index.ts";
import {
  type CommandName,
  findCommands,
  type FoundCommand,
  shortcutLabel,
} from "@kushi/core/core/keyboard/index.ts";
import {
  canOpen,
  type NameProblem,
  isNote,
  nameOf,
  newNotePath,
  type NotePath,
  type VaultEntry,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { isCommandKeyOnly, isShortcut, platform } from "../../editor/view/index.ts";
import { match, type Result } from "@kushi/core/lib/result/index.ts";
import { useNotices } from "../notice/notices.ts";
import { showNotCreated } from "../vault/not-created.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { useBoxDialog } from "./box-dialog.ts";
import { availableCommands, type CommandActions, runnable } from "./commands.ts";
import { storeCommandRun, storedFrequentCommands } from "./command-runs.ts";
import { useComposition } from "./composition.ts";
import { Marked, MarkedFileName } from "./marked.tsx";
import { FoundPlace } from "./found-place.tsx";
import { usePhoneLayout } from "./phone-layout.ts";
import { useCurrentFile, useOpening } from "../panes/panes.tsx";
import { unmarked, useNoteFinder } from "./note-finder.ts";
import { useTokenSearch } from "./token-search.ts";
import { commandTitle } from "./command-title.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { quickSwitcherMessages } from "./quick-switcher.messages.ts";
import { namingMessages } from "../vault/naming.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * The row offering to create a note named what was typed, listed when no
 * note has that name: where the note goes, or why it cannot be created.
 */
type Creating = { readonly name: string; readonly path: Result<NotePath, NameProblem> };

/** The create row for `query`, or undefined when nothing is typed or a note has the name. */
const creatingFor = (
  query: string,
  current: NotePath | undefined,
  files: VaultFiles | undefined,
  tree: readonly VaultEntry[] | undefined,
): Creating | undefined => {
  const name = query.trim();
  if (name === "" || files === undefined || tree === undefined || hasNoteNamed(files, name)) {
    return undefined;
  }
  return { name, path: newNotePath(name, current, tree) };
};

/** Why the create row cannot be chosen (TextField in docs/design-system.md). */
const problemText = (problem: NameProblem): string =>
  match(problem, {
    BlankName: (): string => t(namingMessages.blank),
    NameWithSlash: () => t(namingMessages.backslash),
    DotName: () => t(namingMessages.dot),
    NameTaken: ({ taken }) => t(namingMessages.taken, { name: withoutNoteExtension(taken) }),
  });

/** What the quick switcher lists: nothing yet while the vault is first listed, then the notes found. */
type Shown =
  | { readonly _tag: "Listing" }
  | { readonly _tag: "Found"; readonly notes: readonly LinkSuggestion[] };

/** What the box matches: notes' names (快速切換), or commands' titles (命令面板), after a `>`. */
export type QuickSwitcherMode = "notes" | "commands";

/** What starts the box's text in the command palette. */
const COMMAND_PREFIX = ">";

/** How the box opens: each a new value, so the same key pressed again opens it afresh. */
export type QuickSwitcherOpening = { readonly mode: QuickSwitcherMode };

/** What each mode starts the box with, and what it calls the dialog, the box and the list. */
const MODES = {
  notes: {
    start: "",
    dialog: quickSwitcherMessages.notesDialog,
    box: quickSwitcherMessages.notesBox,
    list: quickSwitcherMessages.notesList,
  },
  commands: {
    start: COMMAND_PREFIX,
    dialog: quickSwitcherMessages.commandsDialog,
    box: quickSwitcherMessages.commandsBox,
    list: quickSwitcherMessages.commandsList,
  },
} as const satisfies Record<
  QuickSwitcherMode,
  { start: string; dialog: Message; box: Message; list: Message }
>;

/** What the box matches when it holds `query`. */
const modeOf = (query: string): QuickSwitcherMode =>
  query.startsWith(COMMAND_PREFIX) ? "commands" : "notes";

/** The commands the command palette lists: those that can run now, but itself. */
const listedCommands = (actions: CommandActions): readonly CommandName[] =>
  availableCommands(actions).filter((command) => command !== "commandPalette");

type QuickSwitcherProps = {
  /**
   * How it opens: matching notes, or commands with `>` typed; undefined
   * while it is closed. A new opening while it is open starts it over in
   * that mode (⌘P after deleting the `>`).
   */
  readonly opening: QuickSwitcherOpening | undefined;
  /** What the commands do now, those the command palette lists and runs. */
  readonly commands: CommandActions;
  /** It closed, a note or a command chosen or not. */
  readonly onClose: () => void;
};

/**
 * 快速切換 (Quick Switcher, QuickSwitcher in docs/design-system.md): a modal
 * dialog with a box to type a note's name into and the notes matching it
 * under it, found as the link suggestions find files (ADR 0006), notes and
 * canvases (白板) only, a canvas with its extension, faint.
 * With nothing typed it lists the recent notes, not the one open now, so
 * Enter goes back to the note before; until there are any, notes by name.
 * ↑↓ choose a note, Enter or a click opens it, Ctrl+Enter (⌘↵) in a pane
 * (窗格) of its own on the right; the note open now only closes it. When no note has the name typed, a last row creates an empty
 * note of that name and opens it, the caret at its start; a name the vault
 * cannot take is said under the list, and the row cannot be chosen. Esc or
 * a click outside close it, the focus back where it was.
 * While an IME composes, its keys are its own and the list waits for the
 * composition to end.
 * A whole path token (路徑代號, `f-…`) typed finds the file it stands for:
 * a note or a canvas opens as any other, another file only shows its path.
 *
 * 命令面板 (Command Palette) is the same box with a `>` typed first: it
 * matches the titles of the commands that can run now, by the same rules,
 * each with its shortcut; Enter or a click closes it and runs the command.
 * With nothing typed after it, the frequent commands (常用的命令) come first, a
 * line under them.
 * Deleting the `>` goes back to notes, typing one goes to commands.
 *
 * In the phone layout it is search (搜尋), over the whole window above the
 * keyboard, and with no `>` finds commands too, listed under 命令 after the notes: 取消 at the box's right and the system's back close it too.
 */
export const QuickSwitcher = (props: QuickSwitcherProps) => {
  const { opening, commands, onClose } = props;
  const phone = usePhoneLayout();
  const ids = useId();
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree);
  const vault = useVault();
  const { openNotes } = useSaving();
  const notices = useNotices();
  const opened = useOpening();
  const current = useCurrentFile();
  const openNote = current !== undefined && isNote(current) ? current : undefined;
  /** When the files were last modified, as of the opening. */
  const [times, setTimes] = useState<ModifiedTimes>(() => new Map());
  /** The frequent commands (常用的命令), as of the opening: the order holds while it is open. */
  const [frequent, setFrequent] = useState<readonly CommandName[]>([]);
  const { files, targets, find } = useNoteFinder(openNote, times);
  /** What the box shows, a composition in progress included. */
  const [typed, setTyped] = useState("");
  /** What the list is filtered by: what was typed, as of the last composition's end. */
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { isComposing, isInputMethodKey, compositionProps } = useComposition((value) => {
    setQuery(value);
    setActive(0);
  });

  /** The opening the box was last started for. */
  const [started, setStarted] = useState<QuickSwitcherOpening | undefined>(undefined);
  // Started while rendering, not in an effect: `useBoxDialog`'s focuses the
  // box, and a key typed right after would land in it before a `>` set there
  // showed, going to notes.
  if (opening !== started) {
    setStarted(opening);
    if (opening !== undefined) {
      setTimes(listing.modifiedNow());
      setFrequent(storedFrequentCommands());
      const { start } = MODES[opening.mode];
      setTyped(start);
      setQuery(start);
      setActive(0);
    }
  }

  const { box, close, dialogProps } = useBoxDialog(opening, onClose);

  const mode = modeOf(query);
  const byToken = useTokenSearch(query, files);
  /** The files of the token typed; what a listing since no longer has is left out. */
  const ofToken =
    byToken._tag === "Searched" ? byToken.paths.filter((path) => targets.has(path)) : [];
  const otherFiles = ofToken.filter((path) => !canOpen(path));

  const found = (): readonly LinkSuggestion[] => {
    if (mode === "commands") return [];
    return [...unmarked(ofToken.filter(canOpen), targets), ...find(query)];
  };
  const shown: Shown =
    files === undefined ? { _tag: "Listing" } : { _tag: "Found", notes: found() };
  const notes = shown._tag === "Found" ? shown.notes : [];
  /** What of the query names a command; undefined while it is for notes alone. A phone's one box finds both. */
  const forCommands =
    mode === "commands"
      ? query.slice(COMMAND_PREFIX.length)
      : phone && query.trim() !== ""
        ? query
        : undefined;
  const foundCommands: readonly FoundCommand[] =
    forCommands === undefined
      ? []
      : findCommands(listedCommands(commands), forCommands, commandTitle, frequent);
  // Not while a token is looked for: Enter right after pasting it would create a note.
  const creating =
    mode === "notes" && byToken._tag !== "Searching" && ofToken.length === 0
      ? creatingFor(query, openNote, files, tree)
      : undefined;
  /** Where the created note goes, when the create row can be chosen. */
  const creatable = creating?.path._tag === "Ok" ? creating.path.value : undefined;
  /** The row that creates a note is after the notes and the commands. */
  const creates = notes.length + foundCommands.length;
  const choices = creates + (creatable === undefined ? 0 : 1);
  const activeIndex = Math.max(0, Math.min(active, choices - 1));
  const chosen = activeIndex < choices ? activeIndex : undefined;
  const optionId = (index: number) => `${ids}-option-${index}`;
  const problemId = `${ids}-problem`;
  const problem = creating?.path._tag === "Err" ? problemText(creating.path.error) : undefined;

  /** Closes it, the focus given back, then opens `path` if it is not the note open now; or `beside` that. */
  const openAt = (path: NotePath, beside = false) => {
    close();
    if (beside) opened.openBeside({ kind: "file", path });
    else if (path !== current) opened.open({ kind: "file", path });
  };

  /** Creates an empty note at `path` and opens it, the caret at its start; or `beside`, none without room for it. */
  const create = async (path: NotePath, beside: boolean) => {
    close();
    if (beside && !opened.checkRoomBeside()) return;
    const created = await vault.createNote(path, "");
    match(created, {
      Ok: () => {
        void listing.list();
        openNotes.focusOnceOpen(path);
        (beside ? opened.openBeside : opened.open)({ kind: "file", path });
      },
      Err: ({ error }) => showNotCreated(notices, path, error),
    });
  };

  /** Closes it, the focus given back, then runs `command`: what it opens takes the focus. */
  const run = (command: CommandName) => {
    close();
    runnable(commands, command)?.();
  };

  /** Runs `command`, chosen in the list: only these count for the frequent ones, not a shortcut pressed here. */
  const runChosen = (command: CommandName) => {
    storeCommandRun(command);
    run(command);
  };

  /** Opens the note at `index`, or runs the command there, or creates a note from the row after them; a note `beside` the pane in use. */
  const choose = (index: number | undefined, beside = false) => {
    if (index === undefined) return;
    const note = notes[index];
    const command = foundCommands[index - notes.length]?.command;
    if (note !== undefined) openAt(note.target.path, beside);
    else if (command !== undefined) runChosen(command);
    else if (creatable !== undefined) void create(creatable, beside);
  };

  const step = (by: number) => setActive(Math.max(0, Math.min(choices - 1, activeIndex + by)));

  return (
    <dialog
      className="dialog quick-switcher"
      aria-label={t(MODES[mode].dialog)}
      {...dialogProps}
      onKeyDown={(event) => {
        // The shell keeps the shortcut from leaving the page under a dialog (`leavePage`):
        // here it is as choosing the command, which closes this first.
        if (!isShortcut("today", event.nativeEvent)) return;
        event.preventDefault();
        event.stopPropagation();
        run("today");
      }}
    >
      <div className="quick-switcher-head">
        <input
          ref={box}
          className="text-field quick-switcher-box"
          role="combobox"
          aria-label={t(MODES[mode].box)}
          aria-expanded
          aria-controls={`${ids}-list`}
          aria-autocomplete="list"
          aria-activedescendant={chosen === undefined ? undefined : optionId(chosen)}
          aria-describedby={problem === undefined ? undefined : problemId}
          placeholder={t(quickSwitcherMessages.placeholder, { prefix: COMMAND_PREFIX })}
          value={typed}
          spellCheck={false}
          autoComplete="off"
          data-1p-ignore
          onChange={(event) => {
            setTyped(event.currentTarget.value);
            if (isComposing()) return;
            setQuery(event.currentTarget.value);
            setActive(0);
          }}
          {...compositionProps}
          onKeyDown={(event) => {
            // An input method's keys pick its candidates; they do not choose a note.
            if (isInputMethodKey(event)) return;
            const keys: Record<string, (() => void) | undefined> = {
              ArrowDown: () => step(1),
              ArrowUp: () => step(-1),
              Enter: () => choose(chosen, isCommandKeyOnly(event.nativeEvent)),
            };
            const action = keys[event.key];
            if (action === undefined) return;
            event.preventDefault();
            action();
          }}
        />
        {phone && (
          <button type="button" className="quick-switcher-cancel" onClick={close}>
            {t(commonMessages.cancel)}
          </button>
        )}
      </div>
      <ul
        id={`${ids}-list`}
        role="listbox"
        aria-label={t(MODES[mode].list)}
        className="quick-switcher-list"
      >
        {notes.map((note, index) => (
          <li
            key={note.target.path}
            id={optionId(index)}
            role="option"
            className="quick-switcher-option"
            aria-selected={index === chosen}
            // Keeps focus in the box, so typing goes on filtering.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => openAt(note.target.path)}
          >
            <span className="quick-switcher-name">
              <MarkedFileName
                name={note.name.text}
                isNote={isNote(note.target.path)}
                ranges={note.nameMatches}
              />
            </span>
            <FoundPlace
              className="quick-switcher-folder"
              path={note.target.path}
              folderMatches={note.folderMatches}
              fileName={note.fileName}
              spaced={phone}
            />
          </li>
        ))}
        {otherFiles.map((path) => (
          <li
            key={path}
            role="option"
            className="quick-switcher-option quick-switcher-file"
            aria-selected={false}
            aria-disabled
            onMouseDown={(event) => event.preventDefault()}
          >
            <span className="quick-switcher-name">{nameOf(path)}</span>
            <FoundPlace className="quick-switcher-folder" path={path} spaced={phone} />
          </li>
        ))}
        {mode === "notes" && foundCommands.length > 0 && (
          <li role="presentation" className="quick-switcher-heading">
            {t(quickSwitcherMessages.commandsHeading)}
          </li>
        )}
        {foundCommands.map(({ command, titleMatches, afterFrequent }, row) => {
          const index = notes.length + row;
          const shortcut = shortcutLabel(command, platform());
          return (
            <li
              key={command}
              id={optionId(index)}
              role="option"
              className={`quick-switcher-option${afterFrequent ? " quick-switcher-apart" : ""}`}
              aria-selected={index === chosen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runChosen(command)}
            >
              <span className="quick-switcher-name">
                <Marked text={commandTitle(command)} ranges={titleMatches} />
              </span>
              {shortcut !== "" && <span className="quick-switcher-shortcut">{shortcut}</span>}
            </li>
          );
        })}
        {creating !== undefined && (
          <li
            id={optionId(creates)}
            role="option"
            className="quick-switcher-option quick-switcher-apart quick-switcher-create"
            aria-selected={chosen === creates}
            aria-disabled={creatable === undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(creates)}
          >
            <span className="quick-switcher-name">
              {t(quickSwitcherMessages.create, { name: creating.name })}
            </span>
            {creatable !== undefined && (
              <FoundPlace className="quick-switcher-folder" path={creatable} spaced={phone} />
            )}
          </li>
        )}
      </ul>
      {mode === "commands" && foundCommands.length === 0 && (
        <p className="quick-switcher-status">{t(quickSwitcherMessages.noCommands)}</p>
      )}
      {mode === "notes" && shown._tag === "Listing" && (
        <p className="quick-switcher-status">{t(quickSwitcherMessages.listing)}</p>
      )}
      {mode === "notes" &&
        shown._tag === "Found" &&
        notes.length === 0 &&
        otherFiles.length === 0 &&
        creating === undefined && (
          <p className="quick-switcher-status">
            {t(
              byToken._tag === "Searching"
                ? quickSwitcherMessages.finding
                : quickSwitcherMessages.noNotes,
            )}
          </p>
        )}
      {problem !== undefined && (
        <p id={problemId} className="quick-switcher-problem">
          {problem}
        </p>
      )}
    </dialog>
  );
};
