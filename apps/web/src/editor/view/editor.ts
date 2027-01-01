import "./editor.css";
import { fromPromise, match, panic, unreachable } from "@kushi/core/lib/result/index.ts";
import {
  applyEditIntent,
  caret as caretAt,
  changeBetween,
  comparePositions,
  type ContentChange,
  createNoteContent,
  codeBlockContent,
  type Edit,
  type EditIntent,
  editKindOf,
  type EditorState,
  foldableOn,
  type Foldable,
  foldAround,
  headingAt,
  headingsOf,
  type NoteHeading,
  foldablesIn,
  foldHeadings,
  foldsAfter,
  foldsOnOpening,
  hiddenBetween,
  imagePlaceAt,
  imagePlaceIn,
  cellAt,
  isSourceShown,
  noTableSources,
  sameCell,
  placeInTables,
  sectionOf,
  selectInTables,
  stepInTables,
  tableAt,
  tableOn,
  tableSourcesAfter,
  tablesOf,
  tablesShown,
  toggleTableSource,
  withinCell,
  type LineChange,
  openingMarkEnd,
  hangingTextEnd,
  openingMarkLineStart,
  indentsItems,
  isCollapsed,
  lineCount,
  lineText,
  linesFinished,
  followSelection,
  type NoteContent,
  type NoteFolds,
  orderedRange,
  type Position,
  positionAfter,
  positionBefore,
  type Selection,
  selectAll,
  selectedText,
  setSelection,
  stepInHangingText,
  taskBoxOf,
  type TaskLine,
  type TaskLineChange,
  toggleFold,
  unfoldAllIn,
  unfoldFor,
  unfoldSections,
  wholeNote,
  withSections,
  withTaskLinesSet,
  wrappedRange,
} from "@kushi/core/editor/core/index.ts";
import { attachBlankSpace, besideText, type BlankSpace, pointInText } from "./blank-space.ts";
import { createDropLine, positionNear, type WindowPoint } from "./drop-line.ts";
import { createCaret, type Plane, type TypingArea } from "./caret.ts";
import { createFoldMotion } from "./fold-motion.ts";
import {
  type Composition,
  composed as composedSoFar,
  endComposition,
  showComposedText,
  startComposition,
} from "./composition.ts";
import {
  CELL_CLASS,
  domFromPosition,
  embedPressed,
  hasDomSelection,
  isHanging,
  LINE_CLASS,
  lineElementsOf,
  onSameRow,
  outsideHiddenSource,
  positionFromDom,
  afterHiddenCalloutSource,
  readDomSelection,
  touchesHiddenSource,
  writeDomSelection,
} from "./dom-position.ts";
import { attachEmbedImages, imageLoadButtonAt, type ImageSource } from "./embed-images.ts";
import { type HeldSelection, holdSelection } from "./held-selection.ts";
import { attachInput, type HistoryMove, type Motion, type RowMove } from "./input.ts";
import { isCommandShiftOnly, platform } from "./keyboard.ts";
import { attachLinkOpening, attachLinkPreview, linkTap, type OpenInternalLink } from "./link.ts";
import { attachNoteEmbeds, type NoteEmbeds, type NoteSource } from "./note-embeds.ts";
import { createSight, type PlaceInNote } from "./sight.ts";
import { attachTapping } from "./tapping.ts";
import { attachLinkSuggestions, type LinkFiles } from "./link-suggestions.ts";
import {
  CALLOUT_TOGGLE_CLASS,
  calloutToggledAt,
  CODE_COPY_CLASS,
  FIGURES_CLASS,
  hideSource,
  renderChange,
  renderNote,
  revealFocusSideways,
  showCurrentCell,
  type TableView,
  tableToggledAt,
  showCalloutSource,
  showFolds,
  showInlineSource,
  showLineMarks,
  taskMarkAt,
} from "./render.ts";
import {
  AFTER_TEXT,
  foldToggleOf,
  hasAfterText,
  lineFoundIn,
  sectionToggledAt,
  showSectionFolds,
} from "./section-folds.ts";
import { createTableKeys } from "./table-keys.ts";
import { attachTablePins } from "./table-pins.ts";
import { showTaskTags, tagOfLine, type TaskTag, TASK_TAG_CLASS } from "./task-tags.ts";

export type EditorView = {
  /** The contenteditable element; it draws the note's lines (see `lineElementsOf`). */
  readonly element: HTMLElement;
  readonly state: () => EditorState;
  /** The text and its undo history, which this view may share with others (`mountEditor`): what changes it from outside a view goes there. */
  readonly content: NoteContent;
  /** The note's raw text. */
  readonly text: () => string;
  /** Moves the selection, in the model and on screen. */
  readonly select: (selection: Selection) => void;
  /**
   * Calls `listener` once no more is typed on a line for now: the caret goes
   * to another line, or the focus leaves the editor. Returns a function that
   * unsubscribes.
   */
  readonly onLineLeft: (listener: () => void) => () => void;
  /** Draws again what `NoteTasks.tagOf` says after each task line: the tasks changed, or the day did. */
  readonly refreshTaskTags: () => void;
  /** The line `tag`, one of those `NoteTasks.choose` was given, is on; undefined once it is gone. */
  readonly lineOfTaskTag: (tag: HTMLElement) => number | undefined;
  /** Whether the caret is on a checkbox with a title, or a task line. */
  readonly canChooseTask: () => boolean;
  /** Does what pressing the tag of the caret's line does. Returns whether there is one. */
  readonly chooseTask: () => boolean;
  /**
   * Has the text only be read, or be edited again. Read-only, it can be
   * selected, copied and its links opened, and no key or press changes it.
   * Made at once, or during a composition once it ends.
   */
  readonly setReadOnly: (readOnly: boolean) => void;
  /**
   * Has the note be read (閱讀), or written in again (編輯). Read, no press or
   * key puts a caret in it or types, and no source shows; but its boxes
   * are checked, its links opened and its sections folded as ever, which
   * `setReadOnly` stops too. A word being composed is typed first. The page stays where it is.
   */
  readonly setReading: (reading: boolean) => void;
  /**
   * Begins writing in a note that was read: focuses it, at once, so that a phone
   * brings its keyboard. The caret is where a tap at `point` of the window is for, or
   * with none where it was, if that is in the upper half of what can be seen,
   * or else on the first line in sight. Nothing scrolls for it.
   */
  readonly beginWriting: (point?: WindowPoint) => void;
  readonly focus: () => void;
  /** Puts the caret where a click at `point` of the window would, or with none or no text there at the end of the text, shown. */
  readonly placeCaretAt: (point: WindowPoint | undefined) => void;
  /**
   * Puts `embeds`, a link that draws each image, in place of the selection,
   * or where they would go from `point` of the window (`showImagePlace`):
   * once what is composed is typed. `embeds` is asked for them right then,
   * told whether the first goes on a line that is there already, with nothing
   * on it. Nothing happens while the editor is read-only.
   */
  readonly insertImages: (
    embeds: (onEmptyLine: boolean) => readonly string[],
    point?: WindowPoint,
  ) => void;
  /**
   * Draws a line where images let go of at `point` would go, or none.
   * Returns whether they can go anywhere: not while it is read-only.
   */
  readonly showImagePlace: (point: WindowPoint | undefined) => boolean;
  /** Says that the editor was moved on the screen other than by scrolling: what floats beside its text goes with it. */
  readonly moved: () => void;
  /** Which callouts, headings and list items are folded, to hand to a view opened from this one (`EditorOptions.folds`). */
  readonly folds: () => NoteFolds;
  /**
   * What folds or unfolds several of its headings and list items, or the one
   * its caret is in; undefined while none of them can fold.
   */
  readonly folding: () => Folding | undefined;
  /** Unfolds what hides `position`, for it to be looked at; the selection stays. Nothing happens while an input method composes. */
  readonly unfoldAt: (position: Position) => void;
  /** Its headings, for an outline (大綱), and the one whose section is at the top of what can be seen, if any. */
  readonly outline: () => NoteOutline;
  /** Scrolls so that the heading on `line` is at the top of what can be seen, unfolding what hides it. */
  readonly showHeading: (line: number) => void;
  /** Whether the note embedded on line `line` is drawn there. */
  readonly drawsNoteAt: (line: number) => boolean;
  /** Which of the note's tables are drawn as tables, and which were switched to their source. */
  readonly tables: () => TableView;
  /** What is at the top of the typing area, for another view to begin there; undefined while the note's start is in sight. */
  readonly place: () => PlaceInNote | undefined;
  /** Scrolls so that `place`, of another view of the same text, is as far from the top as it was there. */
  readonly showPlace: (place: PlaceInNote) => void;
  /**
   * Whether an IME composition is in progress: the browser is editing the
   * lines it is on, and the model catches up when it ends.
   */
  readonly composing: () => boolean;
  /**
   * Ends a composition in progress, what is composed so far staying as typed
   * text: the editor is about to go. The focus leaves it.
   */
  readonly endComposition: () => void;
  /**
   * Whether the editor draws its selection's source: the lines that show
   * their source and the links and inline marks that are expanded. Not until
   * the selection is first shown (the editor focused, a selection given, an
   * edit made): a note just opened draws every line as rendered, whatever its
   * model selection. Once shown, they follow the selection, focused or not.
   */
  readonly showsSelectionSource: () => boolean;
  /**
   * Whether the mouse button is held on the note's text, placing the caret
   * or dragging a selection. Links, inline marks and callouts then stay as they were
   * when it went down, whatever the selection reaches, so the text does not
   * move under the pointer; they follow the selection once it is released.
   */
  readonly pressing: () => boolean;
  /**
   * The line that goes on showing no source with the caret at its end,
   * because folding what is under it put the caret there: the chevron stays
   * where it was pressed, to be pressed again. Until the caret moves or text changes.
   */
  readonly quietTitle: () => number | undefined;
  /**
   * Resolves once the editor has handled the input given so far: no
   * composition is in progress (one that ended has reached the model), the
   * lines it changed are drawn, and the last selectionchange is handled.
   * Does not wait for embedded images to load or for link suggestions to
   * search. Already settled, it resolves on the next microtask.
   */
  readonly settled: () => Promise<void>;
  readonly destroy: () => void;
};

/** How far under the top of what can be seen a heading gone to is. */
const HEADING_BELOW = 8;
/** How much further a heading may be for its section to be the one read: about a row of it is in sight then. */
const HEADING_SEEN = 30;

/** See `EditorView.outline`. */
export type NoteOutline = {
  readonly headings: readonly NoteHeading[];
  readonly current: NoteHeading | undefined;
};

/** The commands for the headings, list items and embedded notes (嵌入) of a note where any can fold (收合). Callouts stay as they are. */
export type Folding = {
  /** Folds every heading, the small ones too; not there while no heading or list item can fold. */
  readonly foldAll?: () => void;
  /** Unfolds every heading and list item. */
  readonly unfoldAll?: () => void;
  /** Folds or unfolds the list item or the heading the caret is in, or the note embedded on its line; not there while it is in none that can fold. */
  readonly foldSection?: () => void;
};

/** What the editor needs to know of the tasks its task lines are linked to. */
export type NoteTasks = {
  /** What to say after a line linked to the task `id`; undefined when there is no such task: the line is a checkbox. */
  readonly tagOf: (id: string) => TaskTag | undefined;
  /** The tag after `line` was pressed, or the shortcut there: choose what becomes of its task. */
  readonly choose: (line: number, tag: HTMLElement, byPointer: boolean) => void;
  /**
   * An edit made here is about to have `lines` say that their tasks are done
   * or cancelled. Returns what those of them that something is asked about
   * first are to say instead: the rest of the edit is made at once, and the
   * answer comes through `NoteContent.setTaskStatuses`, or never.
   */
  readonly finishing: (lines: readonly TaskLine[]) => readonly TaskLineChange[];
  /** An undo or a redo linked `line` to the task `id` again, or not `linked`, took the link away. */
  readonly linkMoved: (id: string, linked: boolean, line: number) => void;
};

/** What an editor may be given besides its text. */
export type EditorOptions = {
  /** The vault's files, for the link suggestions; without them `[[` suggests nothing. */
  readonly linkFiles?: LinkFiles;
  /**
   * The folds of the view this one is opened from, on the same text: its
   * callouts start folded or not as they are there. Without it, each starts
   * as its `-` or `+` says.
   */
  readonly folds?: NoteFolds;
  /** Whether headings and list items fold (收合) too, not only callouts. */
  readonly foldsSections?: boolean;
  /** The selection it starts with, in the text as it is now; without it, the note's start. */
  readonly selection?: Selection;
  /** Where the images the note embeds come from; without it, embeds show no images. */
  readonly images?: ImageSource;
  /** The notes the note embeds (嵌入), to show where they are; without it, each embed of a note is a link. */
  readonly notes?: NoteSource;
  /**
   * For dev builds: called after each input is handled, with the lines it
   * drew (by the note's numbering), to check them against the model, as
   * `logMismatches` in snapshot.ts does. Passed in rather than imported, so
   * a production build, which passes none, leaves the check out.
   */
  readonly checkAfterInput?: (view: EditorView, lines: readonly number[]) => void;
  /**
   * Called when ↑ (no Shift) is pressed with the caret on the note's first
   * visual row, where the browser would only move it to the row's start:
   * the way out of the editor above it (to the note name). It returns
   * whether it took the caret away; when it did not, or without it, the
   * browser moves the caret as usual.
   */
  readonly onUpFromTop?: () => boolean;
  /**
   * Called when an internal link is opened (Cmd+click, Ctrl+click off Apple
   * platforms, or a finger's tap while its source is hidden), with the file it names as
   * written, without a heading (empty for a heading in the same note).
   * Without it, internal links open nothing.
   */
  readonly onOpenLink?: OpenInternalLink;
  /**
   * The part of the window typing is seen in. The page scrolls to keep the
   * caret in it as it is typed at or moved, and as the area changes; without
   * it, the page stays where it is.
   */
  readonly typingArea?: TypingArea;
  /** Images were pasted, with no text beside them that would go in instead. Without it they do nothing. */
  readonly onPasteImages?: (files: readonly File[]) => void;
  /** The plane the editor is on, when its text is drawn larger or smaller than it is, as on a canvas (白板). */
  readonly plane?: Plane;
  /** The tasks lines can be linked to; without them every task line is a checkbox, with nothing after it. */
  readonly tasks?: NoteTasks;
  /** The page whose blank space around the text writes in it when pressed; without it, only the text does. */
  readonly blankSpace?: BlankSpace;
};

/** Resolves after the next frame and the tasks queued before it, such as a selectionchange. */
const afterFrame = () =>
  new Promise<"frame">((resolve) =>
    requestAnimationFrame(() => setTimeout(() => resolve("frame"), 0)),
  );

/**
 * Whether an intent types or deletes text at the caret, rather than breaking
 * a line, changing a list item or picking a link suggestion.
 */
const typesText = (intent: EditIntent): boolean => {
  switch (intent._tag) {
    case "InsertText":
    case "Paste":
    case "DeleteBackward":
    case "DeleteForward":
    case "DeleteSelection":
      return true;
    case "InsertLineBreak":
    case "InsertBreakInItem":
    case "IndentItem":
    case "OutdentItem":
    case "ToggleTask":
    case "CompleteLink":
    case "InsertImages":
      return false;
    default:
      return unreachable(intent);
  }
};

/** The browser refused to write the clipboard, for example without permission. */
class ClipboardWriteFailed {
  readonly _tag = "ClipboardWriteFailed";
  constructor(readonly cause: unknown) {}
}

/**
 * Whether ↑ and ↓ stop at hanging text as if it were rows of its own: in
 * Chromium and in Safari's engine. Firefox moves right, and its `modify`
 * would lose the column to come back to. Nothing but the name tells them
 * apart before a move is made.
 */
const stopsAtHangingText = (): boolean => !navigator.userAgent.includes("Firefox/");

/**
 * Mounts an editor for `noteOrText` inside `host`. The model is the only source
 * of truth: input becomes edit intents, edit intents change the model, and only the
 * lines an intent touched are redrawn.
 *
 * Given a `NoteContent`, it is one of the views of it, sharing its text and
 * undo history with the others; its selection, folds and scrolling are its
 * own. Given a text, it has a content of its own.
 */
export const mountEditor = (
  host: HTMLElement,
  noteOrText: string | NoteContent,
  options: EditorOptions = {},
): EditorView => {
  const content = typeof noteOrText === "string" ? createNoteContent(noteOrText) : noteOrText;
  /** The text as this view has it, and its own selection. */
  let state: EditorState = { note: content.note(), selection: options.selection ?? caretAt(0, 0) };
  // While composing, the browser edits the DOM and nothing is redrawn, so
  // the IME's candidate window stays put; the model catches up at the end.
  let composition: Composition | undefined;
  /** The selected text the caret was put before, as an IME may compose a symbol around it; the model still has the selection. */
  let held: HeldSelection | undefined;

  const container = document.createElement("div");
  container.className = "kushi-editor";
  const element = document.createElement("div");
  element.className = "kushi-editor-text";
  element.contentEditable = "true";
  element.spellcheck = false;
  element.role = "textbox";
  element.ariaMultiLine = "true";
  element.translate = false;
  container.append(element);
  host.append(container);
  const foldsAtStart =
    options.folds === undefined
      ? foldsOnOpening(state.note)
      : foldsAfter(options.folds, state.note);
  let folds = options.foldsSections === true ? withSections(foldsAtStart) : foldsAtStart;
  const drawFolds = () => {
    showFolds(element, folds);
    showSectionFolds(element, folds);
    noteEmbeds.showFolds();
  };
  /** Which tables were switched to their source, in this view alone. */
  let sources = noTableSources(state.note);
  /** The tables as they are to be drawn for the selection as it is. */
  const tablesNow = (): TableView => {
    const { note, selection } = state;
    const shown = tablesShown(sources, selection);
    const all = tablesOf(note);
    const { focus } = selection;
    const cell = isCollapsed(selection) ? cellAt(note, shown, focus) : undefined;
    // Without a caret, a cell's content ends before the spaces after its text.
    const isInSpaces =
      cell !== undefined &&
      cell.cell.beyond === undefined &&
      comparePositions(placeInTables(note, shown, focus, false), focus) < 0;
    return {
      shown,
      sources: all.filter((table) => isSourceShown(sources, table)),
      ...(isInSpaces ? { caret: focus } : {}),
    };
  };
  state = { ...state, selection: selectInTables(state.note, tablesNow().shown, state.selection) };
  /** The tables as they are drawn. */
  let tables = tablesNow();
  const sight = createSight(element, options.typingArea);
  const noteEmbeds: NoteEmbeds =
    options.notes === undefined
      ? {
          at: () => undefined,
          sync: () => {},
          showFolds: () => {},
          foldedAt: () => undefined,
          foundIn: () => undefined,
          pathAround: () => undefined,
          pressedAt: () => undefined,
          destroy: () => {},
        }
      : attachNoteEmbeds(element, options.notes, {
          composing: () => composition !== undefined,
          redraw: () => redrawPlaces(),
          folds: () => folds,
          holding: (change) => {
            sight.holding(change);
            caret.update();
          },
        });
  renderNote(element, state.note, wholeNote(state.note), tables, noteEmbeds.at);
  const { tasks } = options;
  /** Draws the tags of the lines `drawn`, or of every line. */
  const refreshTaskTags = (drawn?: readonly number[]) => {
    // What is composed is the browser's: its lines are drawn again once it ends.
    if (tasks !== undefined && composition === undefined) {
      showTaskTags(lineElementsOf(element), state.note, tasks.tagOf, drawn);
    }
  };
  /** `refreshTaskTags`, and what is folded: a line's 「⋯」 goes by its tag. */
  const refreshAroundText = (drawn?: readonly number[]) => {
    refreshTaskTags(drawn);
    if (composition === undefined) drawFolds();
  };
  refreshAroundText();
  const foldMotion = createFoldMotion(element);
  const caret = createCaret(container, element, options, foldMotion.offsetOf);
  const scale = () => options.plane?.scale() ?? 1;
  const images =
    options.images === undefined
      ? { sync: () => {}, destroy: () => {} }
      : attachEmbedImages(element, options.images);

  const dropLine = createDropLine(container, element);
  const pins = attachTablePins(element, () => {
    // Whoever scrolled away from the caret to read stays there.
    if (!pressing && caret.isDrawn()) revealFocusSideways(element, scale());
    caret.update();
  });
  /** Has the tables of the lines `drawn`, or of every line, keep their first column in sight. */
  const followTables = (drawn?: readonly number[]) => {
    const lines = lineElementsOf(element);
    pins.follow(drawn === undefined ? lines : drawn.flatMap((line) => lines[line] ?? []));
  };
  followTables();

  noteEmbeds.sync();

  /** Runs the dev check on the lines an input drew, once the editor has handled it. */
  const checkAfterInput = (lines: readonly number[]) => options.checkAfterInput?.(view, lines);

  /** See `EditorView.pressing`. An edit or a selection set meanwhile ends it early. */
  let pressing = false;

  /**
   * Whether the last thing done in the editor was a press, not a key or a
   * composition. The selection can still change once the button is released
   * (a click in selected text).
   */
  let pressedLast = false;
  /**
   * Whether a composition's end still has to scroll to the caret: a key is
   * down, or all of it came at once (an emoji picker, dictation). Otherwise
   * the page has followed the composed text already, and what ends it may be
   * a press elsewhere, on some platforms before its mousedown.
   */
  let followsCompositionEnd = false;

  /**
   * `caret.follow`, for what a press may have caused as well as typing: if
   * not `typed`, only where the page follows presses.
   */
  const followIfTyped = (typed: boolean) => {
    if (typed || options.typingArea?.followsPress() === true) caret.follow();
  };

  /** Draws again the lines that embed a note, or no longer do, now that the vault has other files; and those notes. */
  const redrawPlaces = () => {
    const none = { from: 0, removed: 0, inserted: 0 };
    const drawn = renderChange(element, state.note, none, tables, noteEmbeds.at);
    noteEmbeds.sync();
    if (drawn.length === 0) return;
    refreshAroundText(drawn);
    if (document.activeElement === element) showSelection();
    else if (selectionSourceShown) showSource();
  };

  /** `state` with `selection`, its ends at places the tables drawn for it have. */
  const withSelection = (selection: Selection): EditorState => {
    const shown = tablesShown(sources, selection);
    return setSelection(state, selectInTables(state.note, shown, selection));
  };

  const moveSelection = (selection: Selection) => {
    foldMotion.finish();
    if (composition === undefined) dropHeld();
    state = withSelection(selection);
    showSelection();
    checkAfterInput([]);
  };

  const select = (selection: Selection) => {
    pressing = false;
    moveSelection(selection);
  };

  /** Whether `showSource` has run yet (see `EditorView.showsSelectionSource`). */
  let selectionSourceShown = false;

  /** Where folding put the caret (see `EditorView.quietTitle`). */
  let foldedOnto: Position | undefined;
  const quietTitle = (): number | undefined =>
    foldedOnto !== undefined &&
    isCollapsed(state.selection) &&
    comparePositions(state.selection.focus, foldedOnto) === 0
      ? foldedOnto.line
      : undefined;

  /** Draws `next` as what is folded, if that is any change. */
  const setFolds = (next: NoteFolds) => {
    if (next === folds) return;
    foldMotion.finish();
    folds = next;
    drawFolds();
  };

  /**
   * Folds as `next` says, asked for by the person. The focus stays where it
   * is, and the selection too, unless one of its ends would be hidden: then
   * the caret goes to the end of the line that hides it, which goes on
   * showing no source.
   */
  const foldAs = (next: NoteFolds) => {
    state = syncedState();
    const { anchor, focus } = state.selection;
    const isReached = unfoldFor(next, state.selection) !== next;
    const hiding = isReached
      ? (foldAround(next, focus.line) ?? foldAround(next, anchor.line))
      : undefined;
    if (hiding === undefined) {
      setFolds(next);
      caret.update();
      return;
    }
    foldedOnto = { line: hiding.from, column: lineText(state.note, hiding.from).length };
    state = setSelection(state, { anchor: foldedOnto, focus: foldedOnto });
    if (document.activeElement === element) showSelection();
    else showSelectionUnfocused();
    setFolds(next);
    caret.update();
    checkAfterInput([]);
  };

  /** Folds or unfolds what line `title` is the first line of. */
  const toggleFoldAt = (title: number) => {
    if (foldableOn(folds, title) !== undefined) foldAs(toggleFold(folds, title));
  };

  /** Folds as `next` makes of the folds, for a command. What is at the top of the page stays there, or what hides it does. */
  const foldByCommand = async (next: (folds: NoteFolds) => NoteFolds) => {
    if (composition !== undefined) {
      element.blur();
      await settled();
      if (destroyed) return;
    }
    foldMotion.finish();
    const place = sight.place();
    foldAs(next(folds));
    if (place !== undefined) sight.show(place);
  };
  const folding = (): Folding | undefined => {
    const sections = foldablesIn(folds).some(({ kind }) => kind === "heading" || kind === "item");
    const atCaret = (now: NoteFolds): Foldable | undefined => {
      const { line } = state.selection.focus;
      let section = sectionOf(now, line);
      // One that is only a link does not fold.
      if (section?.kind === "embed" && noteEmbeds.at(state.note, line) === undefined) {
        section = section.outer;
      }
      return section?.kind === "callout" ? undefined : section;
    };
    // Read, it has no caret to be in one.
    const hasSection = !reading && atCaret(folds) !== undefined;
    if (!sections && !hasSection) return undefined;
    const toggleAtCaret = (now: NoteFolds) => {
      const section = atCaret(now);
      return section === undefined ? now : toggleFold(now, section.from);
    };
    return {
      ...(sections
        ? {
            foldAll: () => void foldByCommand(foldHeadings),
            unfoldAll: () => void foldByCommand(unfoldSections),
          }
        : {}),
      ...(hasSection ? { foldSection: () => void foldByCommand(toggleAtCaret) } : {}),
    };
  };

  /**
   * Does what a press on line `index` is for, when that press was taken over:
   * `act`, given where the line is by then. During a composition the browser
   * would have ended it with that press, so losing the focus for a moment
   * does, first.
   */
  const pressLine = async (index: number, act: (line: number) => void) => {
    if (composition === undefined) {
      act(index);
      return;
    }
    const line = lineElementsOf(element)[index];
    element.blur();
    await settled();
    if (destroyed || line === undefined) return;
    element.focus({ preventScroll: true });
    const now = lineElementsOf(element).indexOf(line);
    if (now !== -1) act(now);
  };
  /** `toggleFoldAt`, for a press on line `title`: the one way of folding that is seen to move. */
  const pressFold = (title: number) =>
    pressLine(title, (line) => {
      const drawn = lineElementsOf(element)[line] ?? panic(`line ${line} is not drawn`);
      foldMotion.play(drawn, () => toggleFoldAt(line));
    });

  /**
   * Draws the tables again whose look the selection changed: the one of a
   * delimiter row just left or reached, and the spaces drawn after a cell's
   * text. Returns whether any was. The DOM selection may be gone with them.
   */
  const refreshTables = (): boolean => {
    const next = tablesNow();
    const isSame =
      next.shown.length === tables.shown.length &&
      next.shown.every((table, index) => table === tables.shown[index]) &&
      next.sources.length === tables.sources.length &&
      next.sources.every((table, index) => table === tables.sources[index]) &&
      next.caret?.line === tables.caret?.line &&
      next.caret?.column === tables.caret?.column;
    if (isSame) return false;
    tables = next;
    const none = { from: 0, removed: 0, inserted: 0 };
    const drawn = renderChange(element, state.note, none, tables, noteEmbeds.at);
    refreshAroundText(drawn);
    followTables(drawn);
    images.sync();
    return true;
  };

  /**
   * Switches the table with its first line `line` between a table and its
   * source, in this view. The focus and the selection stay, but for a caret
   * on the delimiter row, which goes to the header when that hides.
   */
  const toggleTable = (line: number) => {
    const table = tableAt(state.note, line);
    if (table === undefined) return;
    state = syncedState();
    sources = toggleTableSource(sources, table);
    if (!isSourceShown(sources, table)) {
      state = setSelection(state, selectInTables(state.note, [table], state.selection));
    }
    state = withSelection(state.selection);
    if (document.activeElement === element) showSelection();
    else showSelectionUnfocused();
    refreshTables();
    caret.update();
    checkAfterInput([]);
  };

  /** Redraws the source that shows depending on where the selection is. */
  const showSource = () => {
    selectionSourceShown = true;
    if (reading) {
      hideSource(element);
      return;
    }
    // A table must not move under the pointer.
    if (!pressing) refreshTables();
    // Whatever put the caret into folded content, it has to be seen there.
    setFolds(unfoldFor(folds, state.selection));
    showLineMarks(element, state.note, state.selection, quietTitle());
    showCurrentCell(element, tables, state.selection);
    if (pressing) return;
    showCalloutSource(element, state.note, state.selection, quietTitle());
    showInlineSource(element, state.selection);
  };

  /**
   * Has the browser's selection, where an end of it is in a table, exactly
   * where the editor would put it: beside a cell's text, not among its hidden
   * `|`s, or an IME would compose there.
   */
  const keepInCells = () => {
    const { anchor, focus } = state.selection;
    const reaches =
      tableOn(tables.shown, anchor.line) !== undefined ||
      tableOn(tables.shown, focus.line) !== undefined;
    if (reaches && !hasDomSelection(element, state.selection)) {
      writeDomSelection(element, state.selection);
    }
  };

  /** The browser moved the DOM selection; the model already has it. */
  const selectionMoved = () => {
    showSource();
    if (!pressing) keepInCells();
    if (!pressing) revealFocusSideways(element, scale());
    caret.update();
    suggestions.update();
  };

  /** Where the caret belongs when it is in the source a callout hides (see `afterHiddenCalloutSource`). */
  const caretInHiddenCalloutSource = (): Position | undefined =>
    isCollapsed(state.selection)
      ? afterHiddenCalloutSource(element, state.selection.focus)
      : undefined;

  /**
   * The browser moved the selection, and the source it reaches is still
   * hidden: takes the ends of the selection that are at a line's start or
   * end on screen out over the hidden source there, and a caret to the
   * start of the text after the source a callout hides.
   */
  const settleSelection = () => {
    const { anchor, focus } = state.selection;
    const textStart = caretInHiddenCalloutSource();
    if (textStart !== undefined) {
      // Shown even when it is the position the model has: the browser's caret
      // may be at the end of the hidden `>`, and has to be in the text.
      state = setSelection(state, caretAt(textStart.line, textStart.column));
      showSelection();
      return;
    }
    const outside: Selection = {
      anchor: outsideHiddenSource(element, anchor),
      focus: outsideHiddenSource(element, focus),
    };
    if (
      comparePositions(anchor, outside.anchor) === 0 &&
      comparePositions(focus, outside.focus) === 0 &&
      !isPastText()
    ) {
      selectionMoved();
      return;
    }
    state = withSelection(outside);
    showSelection();
  };

  /**
   * Shows the model's selection. Links, inline marks and callout titles
   * expand before the DOM selection is written, so it is never put in hidden
   * source.
   * With `typed`, it is where typing or deleting text left it, which is what
   * opens the link suggestions.
   */
  const showSelection = (typed = false) => {
    showSource();
    writeDomSelection(element, state.selection);
    revealFocusSideways(element, scale());
    caret.update();
    if (typed) suggestions.typed();
    else suggestions.update();
  };

  /**
   * The selection without the focus, which writing the DOM selection would
   * take, and a phone's keyboard would come with it. Coming back, the editor
   * shows the model's.
   */
  const showSelectionUnfocused = () => {
    if (readDomSelection(element) !== undefined) document.getSelection()?.removeAllRanges();
    if (selectionSourceShown) showSource();
    caret.update();
  };

  /** Has the selected text drawn as it was before it was held. */
  const dropHeld = () => {
    held?.release();
    held = undefined;
  };

  /** Selects the text that is held, unless an IME composes before it: nothing was typed after all. */
  const selectHeld = () => {
    if (held === undefined || composition !== undefined) return;
    dropHeld();
    if (document.activeElement === element) writeDomSelection(element, state.selection);
    // Not the caret put before the text, which would be taken for the selection.
    else document.getSelection()?.removeAllRanges();
    caret.update();
  };

  /** See `InputHandlers.onSymbolKey`. */
  const holdSelected = () => {
    if (!canWrite() || composition !== undefined || held !== undefined) return;
    const now = syncedState();
    const wrapped = wrappedRange(now);
    if (wrapped === undefined) return;
    state = now;
    // The browser edits a line of it, and has to have it drawn.
    setFolds(unfoldAllIn(folds, state.selection));
    showSource();
    held = holdSelection(element, wrapped.start, wrapped.end);
    caret.update();
  };

  /**
   * Draws the lines `change` touched and the images they embed, shows the
   * selection with `show`, then runs the dev check on the lines drawn.
   * Every edit is drawn through here, so none goes unchecked. `redraw` are
   * the line elements to draw again, when the browser left others than the
   * lines `change` names.
   */
  const drawChange = (
    change: LineChange,
    show: () => void = () => showSelection(),
    redraw: LineChange = change,
  ) => {
    pressing = false;
    foldedOnto = undefined;
    foldMotion.finish();
    dropHeld();
    sight.forget();
    sources = tableSourcesAfter(sources, state.note, change);
    state = withSelection(state.selection);
    tables = tablesNow();
    const drawn = renderChange(element, state.note, redraw, tables, noteEmbeds.at);
    folds = foldsAfter(folds, state.note, change);
    refreshAroundText(drawn);
    followTables(drawn);
    images.sync();
    noteEmbeds.sync();
    show();
    checkAfterInput(drawn);
  };

  /** What Delete takes from `target`: its selection, or the character or line break after the caret. */
  const deletedRange = ({ note, selection }: EditorState): Selection =>
    isCollapsed(selection)
      ? { anchor: selection.focus, focus: positionAfter(note, selection.focus) }
      : selection;

  /**
   * Whether a deletion would take folded content no one selected: Delete at
   * the end of a folded line, a word next to what is folded, or Backspace at
   * the start of the line after what a heading or list item hides, which
   * would join the two. It then unfolds that, to be seen before it goes.
   */
  const deletesUnseen = (intent: EditIntent, selection: Selection, targeted: boolean): boolean => {
    const deletes =
      (intent._tag === "DeleteSelection" && targeted) ||
      (intent._tag === "DeleteForward" && isCollapsed(selection));
    if (deletes) {
      const { start, end } = orderedRange(deletedRange({ note: state.note, selection }));
      return hiddenBetween(folds, start, end);
    }
    return intent._tag === "DeleteBackward" && sectionBefore(selection) !== undefined;
  };

  /** The hidden line of a heading or list item that a caret in `selection` is right after, if it is. */
  const sectionBefore = ({ anchor, focus }: Selection): Selection | undefined => {
    if (comparePositions(anchor, focus) !== 0 || focus.column > 0 || focus.line === 0)
      return undefined;
    const line = focus.line - 1;
    const around = foldAround(folds, line);
    if (around === undefined || around.kind === "callout" || focus.line <= around.to) {
      return undefined;
    }
    return caretAt(line, lineText(state.note, line).length);
  };

  /** See `EditorView.setReadOnly`. */
  let readOnly = false;
  /** See `EditorView.setReading`. */
  let reading = false;
  const canWrite = () => !readOnly && !reading;

  /** `edit`, of `before`, but for what it says of tasks that something is asked about first (`NoteTasks.finishing`). */
  const askedFirst = (before: EditorState, edit: Edit): Edit => {
    const finished = tasks === undefined ? [] : linesFinished(before.note, edit);
    const asked = finished.length === 0 ? [] : (tasks?.finishing(finished) ?? []);
    return asked.length === 0 ? edit : withTaskLinesSet(before, edit, asked);
  };

  /**
   * What deleting `range`, a word next to a caret at `focus` outside a
   * table, does when the word is in one: what deleting a character does.
   */
  const enteredFrom = (focus: Position, range: Selection): EditIntent | undefined => {
    const { shown } = tables;
    if (tableOn(shown, focus.line) !== undefined) return undefined;
    const { start, end } = orderedRange(range);
    if (tableOn(shown, start.line) !== undefined) return { _tag: "DeleteBackward" };
    return tableOn(shown, end.line) === undefined ? undefined : { _tag: "DeleteForward" };
  };

  /**
   * Draws what was just recorded, then lets the other views and who listens
   * know. The editor takes the focus, unless `byTap`: a finger's tap on a box
   * leaves it where it is.
   */
  const applyNow = (asked: EditIntent, range: Selection | undefined, byTap: boolean) => {
    if (readOnly || destroyed || (reading && asked._tag !== "ToggleTask")) return;
    selectHeld();
    const { shown } = tables;
    const synced = syncedState();
    // A word next to a cell's edge is another cell's, or another line's.
    const { focus } = synced.selection;
    const isWord =
      range !== undefined && asked._tag === "DeleteSelection" && isCollapsed(synced.selection);
    const entered = isWord ? enteredFrom(focus, range) : undefined;
    const intent = entered ?? asked;
    const targeted =
      entered !== undefined
        ? undefined
        : isWord
          ? withinCell(state.note, shown, focus, range)
          : range;
    const target = targeted === undefined ? synced : setSelection(state, targeted);
    if (deletesUnseen(intent, target.selection, range !== undefined)) {
      const before = intent._tag === "DeleteBackward" ? sectionBefore(target.selection) : undefined;
      setFolds(
        before === undefined ? unfoldAllIn(folds, deletedRange(target)) : unfoldFor(folds, before),
      );
      caret.update();
      checkAfterInput([]);
      return;
    }
    const edit = askedFirst(target, applyEditIntent(target, intent, shown));
    const changed = shared.record(target, edit, editKindOf(intent), performance.now());
    state = edit.state;
    const unfocused = byTap && document.activeElement !== element;
    drawChange(edit.change, () =>
      unfocused ? showSelectionUnfocused() : showSelection(changed && typesText(intent)),
    );
    // A task's box is pressed wherever the caret is.
    if (intent._tag !== "ToggleTask") caret.follow();
    shared.tell();
  };

  const applyAndRender = (intent: EditIntent, range: Selection | undefined, byTap = false) => {
    const asked = state.note;
    shared.whenFree(() => {
      if (state.note === asked) {
        applyNow(intent, range, byTap);
        return;
      }
      // It waited for a composition in another view: where it was meant to be is by now somewhere else.
      const change = changeBetween(asked, state.note);
      const now = (selection: Selection) => followSelection(asked, state.note, change, selection);
      applyNow(
        intent._tag === "ToggleTask"
          ? { ...intent, line: now(caretAt(intent.line, 0)).focus.line }
          : intent,
        range && now(range),
        byTap,
      );
    });
  };

  /** Checks or unchecks the task on `line`; the caret stays where it is. */
  const toggleTask = (line: number, byTap = false) =>
    applyAndRender({ _tag: "ToggleTask", line }, state.selection, byTap);

  /** The line of the task whose box `target` is on, unless its source shows instead. */
  const tappedBoxAt = (target: EventTarget | null): number | undefined => {
    const mark = taskMarkAt(target);
    if (mark === null || getComputedStyle(mark).visibility !== "hidden") return undefined;
    const line = lineElementsOf(element).findIndex((candidate) => candidate.contains(mark));
    return line === -1 || taskBoxOf(state.note, line) === undefined ? undefined : line;
  };

  /** Draws a change made elsewhere: in another view of the text, or outside them all. */
  const follow = ({ note, change, changed, selection, another }: ContentChange) => {
    const before = state.note;
    state = { note, selection };
    if (!changed) return;
    const moved = (position: Position): Position =>
      followSelection(before, note, change, { anchor: position, focus: position }).focus;
    const top = sight.kept();
    const onto = foldedOnto && moved(foldedOnto);
    drawChange(change, () => {
      foldedOnto = onto;
      // Writing the DOM selection would take the focus from wherever it is.
      if (element.contains(document.activeElement)) showSelection();
      else if (selectionSourceShown) showSource();
    });
    if (another) refreshAroundText();
    if (top !== undefined) sight.keep({ ...top, position: moved(top.position) });
  };

  const setReadOnly = (now: boolean) => {
    if (composition !== undefined) {
      void content.composed().then(() => setReadOnly(now));
      return;
    }
    if (now === readOnly) return;
    readOnly = now;
    showWhetherWritten();
  };

  const showWhetherWritten = () => {
    const now = canWrite();
    // First, so that it keeps the focus as it stops being editable.
    if (!now) element.tabIndex = 0;
    element.contentEditable = String(now);
    if (now) element.removeAttribute("tabindex");
    element.ariaReadOnly = now ? null : "true";
    element.toggleAttribute("data-reading", reading && !readOnly);
  };

  const setReading = (now: boolean) => {
    if (now === reading) return;
    if (now) finishComposing();
    const place = sight.place();
    const isFocused = document.activeElement === element;
    // A phone's keyboard goes with the focus.
    if (now) element.blur();
    reading = now;
    // A caret on a table's delimiter row has it drawn as its source.
    const drawnAsTables = tablesOf(state.note).filter((table) => !isSourceShown(sources, table));
    if (now) {
      state = setSelection(state, selectInTables(state.note, drawnAsTables, state.selection));
      if (readDomSelection(element) !== undefined) document.getSelection()?.removeAllRanges();
      if (selectionSourceShown) refreshTables();
    }
    showWhetherWritten();
    if (selectionSourceShown) showSource();
    // For a screen reader, and keys that scroll.
    if (now && isFocused) element.focus({ preventScroll: true });
    if (place !== undefined) sight.show(place);
    caret.update();
    suggestions.update();
    tellLineLeft();
  };

  /** Whether line `index` can be seen, wholly, in the upper part of the typing area a keyboard leaves uncovered. */
  const isInSight = (index: number): boolean => {
    const line = lineElementsOf(element)[index];
    const area = options.typingArea?.now() ?? { top: 0, bottom: window.innerHeight };
    if (line === undefined || foldAround(folds, index) !== undefined) return false;
    const { top, bottom } = line.getBoundingClientRect();
    return top >= area.top && bottom <= (area.top + area.bottom) / 2;
  };

  /** Where writing begins with no place asked for: see `EditorView.beginWriting`. */
  const writingPlace = (): Position => {
    const { focus } = state.selection;
    if (isInSight(focus.line)) return focus;
    const top = sight.place()?.position ?? caretAt(0, 0).focus;
    // Wholly in sight, or typing there would scroll it in.
    const first = state.note.lines.findIndex((_, index) => index >= top.line && isInSight(index));
    return first === -1 ? top : first === top.line ? top : caretAt(first, 0).focus;
  };

  const beginWriting = (point?: WindowPoint) => {
    if (readOnly || destroyed) return;
    const where = point === undefined ? undefined : besideText(element, point);
    const found =
      point === undefined || where === undefined || where === "below"
        ? undefined
        : pointInText(element, point, where)?.position;
    const to = found ?? (where === "below" ? shownEnd() : writingPlace());
    setReading(false);
    pressedLast = true;
    element.focus({ preventScroll: true });
    select({ anchor: to, focus: to });
  };

  /** The line being typed on: the caret's, while the editor has the focus. */
  const typingLine = ({ selection } = state): number | undefined =>
    !reading && element.contains(document.activeElement) ? selection.focus.line : undefined;

  const lineLeftListeners = new Set<() => void>();
  let lastTypingLine: number | undefined;
  const tellLineLeft = () => {
    // Drawing while the pointer places the caret would move the text under it.
    if (composition !== undefined || pressing) return;
    const now = typingLine();
    if (now === lastTypingLine) return;
    const left = lastTypingLine !== undefined;
    lastTypingLine = now;
    if (left) for (const listener of lineLeftListeners) listener();
  };

  /** The tag after the caret's line, with the line. */
  const tagAtCaret = () => {
    const { line } = state.selection.focus;
    const tag = tagOfLine(lineElementsOf(element)[line]);
    return tag === undefined ? undefined : { line, tag };
  };

  const chooseTask = (): boolean => {
    const at = composition === undefined ? tagAtCaret() : undefined;
    if (at === undefined || tasks === undefined) return false;
    tasks.choose(at.line, at.tag, false);
    return true;
  };

  /** Undo or redo: back to the state before or after a step, scrolled to its caret. */
  const moveInHistory = (move: HistoryMove) => shared.whenFree(() => moveInHistoryNow(move));

  const moveInHistoryNow = (move: HistoryMove) => {
    if (composition !== undefined || !canWrite() || destroyed) return;
    const edit = move === "undo" ? shared.undo() : shared.redo();
    if (edit === undefined) return;
    state = edit.state;
    drawChange(edit.change, () => {
      showSelection();
      if (!caret.reveal()) {
        lineElementsOf(element)[state.selection.focus.line]?.scrollIntoView({ block: "nearest" });
      }
      caret.follow();
    });
    shared.tell();
    const { taskLink } = edit;
    if (taskLink !== undefined) tasks?.linkMoved(taskLink.id, taskLink.linked, edit.change.from);
  };

  /** Who waits for the editor to handle its next selectionchange or composition end. */
  const handledWaiters: (() => void)[] = [];
  const handled = () => {
    for (const resolve of handledWaiters.splice(0)) resolve();
  };
  const nextHandled = () =>
    new Promise<"handled">((resolve) => handledWaiters.push(() => resolve("handled")));
  let destroyed = false;

  /**
   * Whether the DOM selection is somewhere the model does not have yet: the
   * browser moved it, and the selectionchange that tells the editor is still
   * to come. Outside the editor, the editor has nothing to handle.
   */
  const selectionPending = (): boolean => {
    const dom = readDomSelection(element);
    if (dom === undefined) return false;
    const { anchor, focus } = state.selection;
    return comparePositions(dom.anchor, anchor) !== 0 || comparePositions(dom.focus, focus) !== 0;
  };

  // Lines are redrawn while the editor handles an event, so once nothing is
  // left to handle, they are drawn.
  const settled = async (): Promise<void> => {
    // Handlers change these while the loops wait.
    const composing = () => composition !== undefined && !destroyed;
    const selectionToHandle = () => selectionPending() && !destroyed;
    while (composing()) await nextHandled();
    while (selectionToHandle()) {
      // The browser fires a selectionchange before the next frame's tasks are
      // done; if none came, none is coming, so this resolves after a frame
      // rather than waiting forever for one.
      const by = await Promise.race([nextHandled(), afterFrame()]);
      if (by === "frame") return;
    }
  };

  /** The state with the selection the DOM has now, which the browser may have moved. */
  const syncedState = (): EditorState => {
    if (held !== undefined) return state;
    const selection = readDomSelection(element);
    if (selection === undefined) return state;
    return setSelection(state, isBesideFoldToggle() ? atTextStart(selection, false) : selection);
  };

  /** Whether what is drawn after a line's text is between two places next to each other: the browser would stop at it. */
  const crossesAfterText = (a: Position, b: Position): boolean =>
    a.line !== b.line && hasAfterText(lineElementsOf(element)[Math.min(a.line, b.line)]);

  /**
   * Whether the browser put the caret past what is drawn after a line's text,
   * where an IME would compose, or in it, as End does in Firefox, where the
   * text of an IME would be lost.
   */
  const isPastText = (): boolean => {
    const node = document.getSelection()?.focusNode;
    if (!(node instanceof Element) || !element.contains(node)) return false;
    return hasAfterText(node) || node.matches(AFTER_TEXT);
  };

  /** Whether the browser put the caret beside the chevron a line starts with, which it came past to the text. */
  const isBesideFoldToggle = (): boolean => {
    const {
      focusNode = null,
      focusOffset = 0,
      isCollapsed: isCaret,
    } = document.getSelection() ?? {};
    return (
      isCaret === true &&
      focusNode instanceof Element &&
      element.contains(focusNode) &&
      focusOffset <= 1 &&
      foldToggleOf(focusNode) !== undefined
    );
  };

  /**
   * Where one character left or right of `focus` is, when that is in folded
   * content: past all of it, at the end of the line that hides it or the start of the
   * line after it. With no line after it, the caret stays.
   */
  const pastFolded = (direction: "backward" | "forward", focus: Position): Position | undefined => {
    const backward = direction === "backward";
    const next = backward ? positionBefore(state.note, focus) : positionAfter(state.note, focus);
    const around = foldAround(folds, next.line);
    if (around === undefined || foldAround(folds, focus.line) !== undefined) return undefined;
    return besideFold(around, backward);
  };

  /** Right before what `foldable` hides, or right after it; with no line after it, before it. */
  const besideFold = ({ from, to }: Foldable, before: boolean): Position =>
    before || to + 1 >= lineCount(state.note)
      ? { line: from, column: lineText(state.note, from).length }
      : { line: to + 1, column: 0 };

  /**
   * Where a caret move ends when the editor makes it itself: into or inside
   * the hanging text a line starts with (a heading's, list item's or quote's
   * marks), where every column is one stop; Home on the first visual row of a
   * line with an opening mark; and one character left or right to the
   * edge of source that is still hidden, where the browser would skip or stop
   * short of it. Undefined leaves the move to the browser.
   */
  const motionTarget = (
    motion: Exclude<Motion, "lineEnd" | "wordLeft" | "wordRight" | RowMove>,
    selection: Selection,
  ): Position | undefined => {
    const { focus } = selection;
    if (motion === "lineStart") {
      const markEnd = openingMarkEnd(state.note, focus.line);
      if (markEnd === undefined) return undefined;
      if (focus.column > markEnd && !onSameRow(element, focus, { ...focus, column: markEnd })) {
        return undefined;
      }
      const column = openingMarkLineStart(state.note, focus);
      return column === undefined ? undefined : { ...focus, column };
    }
    const backward = motion === "left";
    const direction = backward ? "backward" : "forward";
    const past = pastFolded(direction, focus);
    if (past !== undefined) return past;
    const step = stepInTables(state.note, tables.shown, focus, direction);
    if (step !== undefined) {
      const from = cellAt(state.note, tables.shown, focus);
      const isInCell = sameCell(from, cellAt(state.note, tables.shown, step));
      return isInCell && !touchesHiddenSource(element, step) ? undefined : step;
    }
    const inHanging = stepInHangingText(state.note, focus, backward ? "backward" : "forward");
    if (inHanging !== undefined) return inHanging;
    const next = backward ? positionBefore(state.note, focus) : positionAfter(state.note, focus);
    return touchesHiddenSource(element, next) || crossesAfterText(focus, next) ? next : undefined;
  };

  /**
   * A key of the browser's own (a word sideways, in Firefox) took the focus
   * from `from` into what a heading or list item hides: it goes on past it.
   * Not to be seen there, which would unfold it.
   */
  const passFolded = (from: Position) => {
    const { anchor, focus } = state.selection;
    const around = foldAround(folds, focus.line);
    if (around === undefined || around.kind === "callout") return;
    const past = besideFold(around, comparePositions(focus, from) < 0);
    const isCaret = isCollapsed(state.selection);
    state = setSelection(state, { anchor: isCaret ? past : anchor, focus: past });
    writeDomSelection(element, state.selection);
  };

  /** Whether ↑ from `selection` leaves the editor: a caret on the note's first visual row. */
  const leavesUp = (selection: Selection): boolean =>
    isCollapsed(selection) &&
    selection.focus.line === 0 &&
    onSameRow(element, selection.focus, caretAt(0, 0).focus);

  /**
   * Readies End from the hanging text a line starts with: Chromium takes the
   * end of the hanging text for the end of the row, so the focus first goes
   * to where the line's text starts. The browser then makes the move itself:
   * only it can put the caret at the end of a wrapped row, which is the same
   * position as the start of the next one.
   */
  const leaveHangingText = ({ anchor, focus }: Selection) => {
    const textStart = hangingTextEnd(state.note, focus.line);
    if (textStart === 0 || focus.column > textStart) return;
    // On Apple platforms the move is made from a selection's end, not its
    // focus: moving the focus of one made upwards would only shorten it.
    if (platform() === "apple" && comparePositions(focus, anchor) < 0) return;
    // As the editor's own move, which shows the source the caret is then
    // beside: from source still hidden, Firefox's End goes nowhere.
    select({ anchor, focus: { ...focus, column: textStart } });
  };

  /** The selection with its focus where the text of the focus's line starts, or a caret there. */
  const atTextStart = ({ anchor, focus }: Selection, extend: boolean): Selection => {
    const start = { ...focus, column: hangingTextEnd(state.note, focus.line) };
    return { anchor: extend ? anchor : start, focus: start };
  };

  /**
   * The end of a selection that ↑ or ↓ without Shift leaves it from: its
   * focus, or on Apple platforms the end the key goes towards.
   */
  const leftFrom = (move: RowMove, { anchor, focus }: Selection): Position => {
    if (platform() !== "apple") return focus;
    const order = comparePositions(anchor, focus);
    return (move === "up" ? order < 0 : order > 0) ? anchor : focus;
  };

  /**
   * Makes ↑ or ↓ where hanging text is in the way: on the line the move
   * starts from, or the one it may reach. Each step is the browser's own, so
   * it keeps the column to come back to, but some browsers take each piece
   * of hanging text for a row of its own (see `stopsAtHangingText`): the
   * focus goes on until it is out of them. Returns whether it made the move; elsewhere the browser's is right.
   */
  const moveByRow = (move: RowMove, extend: boolean): boolean => {
    const dom = document.getSelection();
    const selection = readDomSelection(element);
    if (dom === null || selection === undefined || !stopsAtHangingText()) return false;
    // With no caret to move, the keys scroll.
    if (!canWrite()) return false;
    const { anchor, focus } = selection;
    const from = extend ? focus : leftFrom(move, selection);
    const next = from.line + (move === "up" ? -1 : 1);
    const textStart = hangingTextEnd(state.note, from.line);
    const reachesHanging =
      next >= 0 && next < lineCount(state.note) && hangingTextEnd(state.note, next) > 0;
    if (textStart === 0 && !reachesHanging) return false;
    // From the hanging text, the move is the one from where the text starts.
    if (
      from.column < textStart ||
      (from === focus && dom.focusNode !== null && isHanging(dom.focusNode))
    ) {
      select(atTextStart({ anchor, focus: from }, extend));
    }
    let before: Node | null;
    let offset: number;
    do {
      ({ focusNode: before, focusOffset: offset } = dom);
      dom.modify(extend ? "extend" : "move", move === "up" ? "backward" : "forward", "line");
    } while (
      dom.focusNode !== null &&
      isHanging(dom.focusNode) &&
      (dom.focusNode !== before || dom.focusOffset !== offset)
    );
    // No row further on, above the note's first: its text is as far as it goes.
    if (dom.focusNode !== null && isHanging(dom.focusNode)) {
      // Extended from the marks themselves, the selection stays as it was.
      const stays = extend && focus.column < textStart;
      select(stays ? selection : atTextStart(syncedState().selection, extend));
    }
    // A key's own move scrolls; `modify` does not.
    caret.revealFocus();
    return true;
  };

  /** Makes ↑ or ↓ in a table or into one, where browsers go from cell to cell sideways, or past the table. */
  const tableKeys = createTableKeys(element);
  const moveInTables = (move: RowMove, extend: boolean): boolean => {
    // With no caret to move, the keys scroll.
    if (!canWrite() || (tables.shown.length === 0 && options.notes === undefined)) return false;
    const { selection } = syncedState();
    const from = extend ? selection.focus : leftFrom(move, selection);
    const hides = (line: number) => foldAround(folds, line)?.from;
    const to = tableKeys.move({
      note: state.note,
      tables: tables.shown,
      from,
      selection,
      move,
      hides,
      drawsNote: (line) => noteEmbeds.at(state.note, line) !== undefined,
    });
    if (to === undefined) return false;
    select({ anchor: extend ? selection.anchor : to, focus: to });
    tableKeys.moved(state.selection);
    caret.revealFocus();
    return true;
  };

  const onMotion = (motion: Motion, extend: boolean): boolean => {
    const { selection } = syncedState();
    if (motion === "lineEnd") {
      leaveHangingText(selection);
      return false;
    }
    if (motion === "up" || motion === "down") {
      if (motion === "up" && !extend && leavesUp(selection) && options.onUpFromTop?.() === true) {
        return true;
      }
      return moveInTables(motion, extend) || moveByRow(motion, extend);
    }
    // Without Shift, the browser collapses a selection to one of its ends.
    if (motion !== "lineStart" && !extend && !isCollapsed(selection)) return false;
    // Words are the browser's, but from beside what is folded some stay where they are.
    const target =
      motion === "wordLeft" || motion === "wordRight"
        ? pastFolded(motion === "wordLeft" ? "backward" : "forward", selection.focus)
        : motionTarget(motion, selection);
    if (target === undefined) return false;
    select({ anchor: extend ? selection.anchor : target, focus: target });
    caret.follow();
    return true;
  };

  // Attached before the input layer, so while the list is open its keys reach it first.
  const suggestions =
    options.linkFiles === undefined
      ? { typed: () => {}, update: () => {}, moved: () => {}, destroy: () => {} }
      : attachLinkSuggestions(element, container, {
          scale,
          files: options.linkFiles,
          self: () => options.images?.notePath,
          state: () => state,
          composing: () => composition !== undefined,
          bottom: () => options.typingArea?.now()?.bottom,
          complete: (text, title) =>
            applyAndRender(
              { _tag: "CompleteLink", text, ...(title === undefined ? {} : { title }) },
              undefined,
            ),
        });

  /**
   * Deletes a selection an IME is about to replace that goes from one cell to
   * another, or out of a table: the browser would take the cells away.
   */
  const clearAcrossCells = () => {
    const { note, selection } = state;
    const anchor = cellAt(note, tables.shown, selection.anchor);
    const focus = cellAt(note, tables.shown, selection.focus);
    if (isCollapsed(selection) || (anchor === undefined && focus === undefined)) return;
    if (sameCell(anchor, focus) || !canWrite()) return;
    const before = state;
    const edit = askedFirst(
      before,
      applyEditIntent(before, { _tag: "DeleteSelection" }, tables.shown),
    );
    shared.record(before, edit, "typing", performance.now());
    state = edit.state;
    drawChange(edit.change);
  };

  /** The composition is over: what it left on screen goes into the model. */
  const compositionEnded = (typed: string) => {
    if (composition === undefined) return;
    const { edit: composed, redraw } = endComposition(
      element,
      state,
      composition,
      tables.shown,
      typed,
    );
    composition = undefined;
    const before = state;
    const edit = askedFirst(before, composed);
    shared.composing(false);
    // Composed text is typing, one step with the typing around it. A cancelled composition typed nothing.
    const changed = shared.record(before, edit, "typing", performance.now());
    state = edit.state;
    drawChange(edit.change, () => showSelection(changed), redraw);
    followIfTyped(followsCompositionEnd);
    shared.tell();
    // Left as they were while it lasted.
    refreshAroundText();
    shared.runWaiting();
    tellLineLeft();
    handled();
  };

  const finishComposing = () => {
    if (composition === undefined) return;
    // The input method lets go of it, and most browsers say so at once.
    const { typed } = composition;
    element.blur();
    compositionEnded(typed);
  };

  /** The content as this view has it: every edit made here is recorded there. */
  const shared = content.show({
    // While composing, what is on screen is ahead of the text.
    selection: () => (composition === undefined ? syncedState() : state).selection,
    typingLine: () => typingLine(composition === undefined ? syncedState() : state),
    finishComposing,
    follow,
  });

  /** The place in the text that goes with `point`, wherever in the window that is; undefined with nothing drawn. */
  const placeNear = (point: WindowPoint): Position | undefined => positionNear(element, point);

  const showImagePlace = (point: WindowPoint | undefined): boolean => {
    const position = point === undefined || !canWrite() ? undefined : placeNear(point);
    if (position === undefined) dropLine.hide();
    else dropLine.show(imagePlaceAt(state.note, tables.shown, position));
    return position !== undefined;
  };

  const insertImages = async (
    embeds: (onEmptyLine: boolean) => readonly string[],
    point?: WindowPoint,
  ) => {
    dropLine.hide();
    if (composition !== undefined) {
      element.blur();
      await settled();
    }
    // What the images are called is only settled as they go in.
    shared.whenFree(() => {
      if (!canWrite() || destroyed) return;
      const at = point === undefined ? undefined : placeNear(point);
      const range = at === undefined ? undefined : { anchor: at, focus: at };
      const target = range === undefined ? syncedState() : setSelection(state, range);
      const place = imagePlaceIn(target, tables.shown);
      const onEmptyLine = place.kind === "line" && place.on;
      applyNow({ _tag: "InsertImages", embeds: embeds(onEmptyLine) }, range, false);
    });
  };

  const pressEnded = () => {
    if (!pressing) return;
    pressing = false;
    foldedOnto = undefined;
    // A press that was taken over (Cmd+click on a link) may leave the
    // selection outside the editor: then there is nothing to show.
    if (composition !== undefined || readDomSelection(element) === undefined) {
      tellLineLeft();
      return;
    }
    state = syncedState();
    settleSelection();
    followIfTyped(false);
    checkAfterInput([]);
    tellLineLeft();
  };

  const detachInput = attachInput(element, {
    onEditIntent: applyAndRender,
    onPasteImages: (files) => {
      if (canWrite()) options.onPasteImages?.(files);
    },
    selectedText: () => selectedText(syncedState(), tables.shown),
    onSelectAll: () => select(selectAll(state).selection),
    indentsItems: () =>
      canWrite() && document.activeElement === element && indentsItems(syncedState(), tables.shown),
    onChooseTask: () => {
      state = syncedState();
      return chooseTask();
    },
    onMotion,
    onDragPastHanging: (position) => {
      const { anchor, focus } = syncedState().selection;
      if (focus.line === position.line && focus.column === position.column) return;
      moveSelection({ anchor, focus: position });
    },
    onPressStart: () => {
      pressing = true;
    },
    onPressEnd: pressEnded,
    onMarkerPress: (position, extend, byFinger) => {
      // A task's box only checks or unchecks it: the caret stays where it is.
      if (taskBoxOf(state.note, position.line) !== undefined) {
        toggleTask(position.line, byFinger || reading);
        return;
      }
      if (reading) return;
      const { anchor } = syncedState().selection;
      element.focus({ preventScroll: true });
      select(extend ? { anchor, focus: position } : caretAt(position.line, position.column));
    },
    onHistory: moveInHistory,
    onSelectionChange: (vertical) => {
      if (held !== undefined && composition === undefined) {
        // The caret put before the text that is held.
        caret.update();
      } else if (composition === undefined && readDomSelection(element) === undefined) {
        // One elsewhere on the page, as in another pane: nothing here moved.
        caret.update();
        suggestions.update();
      } else if (composition === undefined) {
        // Not when the caret is where it was: the editor's own writing of the
        // selection, or the focus coming back to someone reading elsewhere.
        const moved = selectionPending();
        if (moved) foldMotion.finish();
        const before = state.selection.focus;
        state = syncedState();
        if (moved && !pressing && !pressedLast) passFolded(before);
        // Page Up and Page Down, which only the browser can make, may end in
        // hanging text; so may ↑ and ↓ in Firefox, at an item with no text.
        const focusNode = document.getSelection()?.focusNode ?? null;
        if (moved && vertical !== undefined && focusNode !== null && isHanging(focusNode)) {
          select(atTextStart(state.selection, !isCollapsed(state.selection)));
        }
        if (moved && isBesideFoldToggle()) {
          select(atTextStart(state.selection, false));
        }
        // Setting the selection would lose the column ↑ and ↓ come back to,
        // which matters little in the source a callout hides: it is short, at
        // the line's start, and ↓ from inside it would stop twice on the line.
        if (pressing || (vertical !== undefined && caretInHiddenCalloutSource() === undefined))
          selectionMoved();
        else settleSelection();
        if (moved && !pressing) followIfTyped(!pressedLast);
        checkAfterInput([]);
      } else {
        caret.update();
        followIfTyped(!pressedLast);
        followsCompositionEnd = false;
      }
      tellLineLeft();
      handled();
    },
    onCompositionStart: () => {
      shared.composing(true);
      foldMotion.finish();
      pressing = false;
      pressedLast = false;
      followsCompositionEnd = true;
      if (held !== undefined) {
        // The caret is where it composes, and what it goes around is drawn.
        composition = startComposition(state, held);
        return;
      }
      state = syncedState();
      // The browser edits the lines the selection takes in, and has to have them drawn.
      if (!isCollapsed(state.selection)) setFolds(unfoldAllIn(folds, state.selection));
      clearAcrossCells();
      selectionMoved();
      composition = startComposition(state);
    },
    onSymbolKey: holdSelected,
    onComposed: (typed) => {
      if (composition === undefined) return;
      composition = composedSoFar(composition, typed);
      showComposedText(element, composition);
      caret.update();
    },
    onCompositionEnd: compositionEnded,
  });
  /** Opens a link: one of a note embedded here from where that is. */
  const openLink = (target: string, beside: boolean, link: HTMLElement) => {
    const from = noteEmbeds.pathAround(link);
    if (from === undefined) options.onOpenLink?.(target, beside);
    else options.notes?.openLink(from, target, beside);
  };
  const onOpenLink = options.onOpenLink === undefined ? undefined : openLink;
  const detachLinkOpening = attachLinkOpening(element, onOpenLink);
  const detachTapping = attachTapping(element, (target) => {
    const open = linkTap(element, target, onOpenLink, reading);
    if (open !== undefined) return open;
    const load = imageLoadButtonAt(target);
    if (load !== undefined) return () => load.click();
    const press = noteEmbeds.pressedAt(target);
    if (press !== undefined) return () => press(false);
    const box = tappedBoxAt(target);
    if (box !== undefined) return () => void pressLine(box, (line) => toggleTask(line, true));
    const table = tableToggledAt(element, target);
    if (table !== undefined) return () => void pressLine(table, toggleTable);
    const title =
      sectionToggledAt(element, target) ??
      noteEmbeds.foldedAt(target) ??
      calloutToggledAt(element, target);
    return title === undefined ? undefined : () => void pressFold(title);
  });
  const detachLinkPreview = attachLinkPreview(element, container, (urlEnd) => {
    if (reading) return;
    element.focus();
    select({ anchor: urlEnd, focus: urlEnd });
  });
  const onFocusChange = () => caret.update();
  const onBlur = () => {
    caret.update();
    tellLineLeft();
  };
  /**
   * Whether a mouse button, any of them, is going down on the editor: the
   * focus this brings comes before the browser is done with the mousedown.
   */
  let mouseGoingDown = false;
  const mouseGoesDown = () => {
    mouseGoingDown = true;
    setTimeout(() => {
      mouseGoingDown = false;
    }, 0);
  };
  // Focus that comes back without a press of the mouse (Tab, a dialog giving it
  // back) finds the selection where it was; a press places it where pressed.
  // `:active` alone does not tell them apart: Firefox sets it after the focus.
  const onFocus = () => {
    if (reading || mouseGoingDown || element.matches(":active")) caret.update();
    else showSelection();
    tellLineLeft();
  };
  element.addEventListener("focus", onFocus);
  element.addEventListener("blur", onBlur);
  const onPress = ({ target }: Event) => {
    // Pressed again on its way, a fold goes back from where it is.
    const toggled =
      sectionToggledAt(element, target) ??
      noteEmbeds.foldedAt(target) ??
      calloutToggledAt(element, target);
    if (toggled === undefined) foldMotion.finish();
    selectHeld();
    pressedLast = true;
  };
  const onKey = () => {
    foldMotion.finish();
    selectHeld();
    pressedLast = false;
    followsCompositionEnd = true;
  };
  const onKeyUp = () => {
    selectHeld();
    followsCompositionEnd = false;
  };
  // Before the input layer hears of the same press or key.
  element.addEventListener("mousedown", onPress, { capture: true });
  element.addEventListener("keydown", onKey, { capture: true });
  element.addEventListener("keyup", onKeyUp);
  // The key can be released elsewhere.
  element.addEventListener("blur", onKeyUp);
  // A code block scrolling sideways moves the text under the caret.
  element.addEventListener("scroll", onFocusChange, { capture: true });

  /** The tag after a line `target` is, if it is one. */
  const taskTagOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>(`.${TASK_TAG_CLASS}`) : null;
  /** The copy button `target` is, if it is one. */
  const copyButtonOf = (target: EventTarget | null): Element | null =>
    target instanceof Element ? target.closest(`.${CODE_COPY_CLASS}`) : null;
  // Pressing the copy button must not move the caret or take the focus.
  // Pressing an image area puts the caret at the end of the line above it.
  let pressedByFinger = false;
  const onPointerDown = (event: PointerEvent) => {
    pressedByFinger = event.pointerType === "touch";
  };
  const onMouseDown = (event: MouseEvent) => {
    mouseGoesDown();
    if (copyButtonOf(event.target) !== null) event.preventDefault();
    if (reading) return;
    const embed = event.target instanceof Element ? embedPressed(element, event.target) : undefined;
    if (embed !== undefined) {
      pressEmbed(event, embed);
      return;
    }
    const figures =
      event.target instanceof Element ? event.target.closest(`.${FIGURES_CLASS}`) : null;
    if (figures === null || event.button !== 0) return;
    event.preventDefault();
    const inCell = figures.closest(`.${CELL_CLASS}`);
    const cellEnd = inCell === null ? undefined : positionFromDom(element, figures, 0);
    if (cellEnd !== undefined) {
      element.focus({ preventScroll: true });
      select({ anchor: cellEnd, focus: cellEnd });
      return;
    }
    const line = lineElementsOf(element).findIndex(
      (candidate) => candidate === figures.previousElementSibling,
    );
    if (line === -1) return;
    element.focus({ preventScroll: true });
    select(caretAt(line, lineText(state.note, line).length));
  };
  /** Puts the caret at the end of the line that embeds the note `embed` draws, which was pressed, unless that opened a link. */
  const pressEmbed = (event: MouseEvent, embed: HTMLElement) => {
    if (event.button !== 0 || event.defaultPrevented) return;
    event.preventDefault();
    const at = positionFromDom(element, embed, embed.childNodes.length);
    if (at === undefined) return;
    void pressLine(at.line, (line) => {
      const { anchor } = syncedState().selection;
      const end = { line, column: lineText(state.note, line).length };
      element.focus({ preventScroll: true });
      select({ anchor: event.shiftKey ? anchor : end, focus: end });
      followIfTyped(false);
    });
  };

  /** The end of the text as it shows: what is folded at the end stays so. */
  const shownEnd = (): Position => {
    const last = lineCount(state.note) - 1;
    const line = foldAround(folds, last)?.from ?? last;
    return { line, column: lineText(state.note, line).length };
  };
  /**
   * Puts the selection's focus where blank space at `point` is for, and its
   * anchor at `anchor`, or there too: below the text at its end, beside it at
   * that end of the row at that height, and in a drag over it, where a click
   * would.
   */
  const goBeside = (point: WindowPoint, anchor: Position | undefined) => {
    const where = besideText(element, point);
    const to = where === "below" ? undefined : pointInText(element, point, where);
    if (to === undefined) {
      const end = shownEnd();
      moveSelection({ anchor: anchor ?? end, focus: end });
      return;
    }
    const { position, wraps, found } = to;
    // On a row's text, not in what hangs before it: as a click there.
    const textStart = hangingTextEnd(state.note, position.line);
    const hangs = where !== "on" && wraps && position.column < textStart;
    const focus = hangs ? { ...position, column: textStart } : position;
    moveSelection({ anchor: anchor ?? focus, focus });
    if (where !== "right" || !wraps) return;
    // Only the browser can put the caret at the end of a wrapped row, which is also the start of the next.
    const selection = document.getSelection();
    // Firefox makes no move from the hidden source of a link or bold text the row starts with.
    if (hangs || found === undefined) {
      const { node, offset } = domFromPosition(element, focus);
      selection?.collapse(node, offset);
    } else selection?.collapse(found.offsetNode, found.offset);
    selection?.modify("move", "forward", "lineboundary");
    state = syncedState();
    if (anchor !== undefined) {
      // Not made by extending: on Apple platforms that moves the end of a selection made upwards, not its focus.
      moveSelection({ anchor, focus: state.selection.focus });
      return;
    }
    selectionMoved();
  };
  /** Where the selection a press on blank space drags begins. */
  let draggedFrom: Position | undefined;
  const pressBlank = (point: WindowPoint, extend: boolean): boolean => {
    if (!canWrite()) return false;
    const place = () => {
      const anchor = extend ? syncedState().selection.anchor : undefined;
      mouseGoesDown();
      element.focus({ preventScroll: true });
      pressing = true;
      goBeside(point, anchor);
      draggedFrom = syncedState().selection.anchor;
    };
    foldMotion.finish();
    selectHeld();
    pressedLast = true;
    if (composition === undefined) {
      place();
      return true;
    }
    // The press ends it, as one on the text does.
    element.blur();
    void settled().then(() => {
      if (destroyed || !canWrite()) return;
      place();
      pressEnded();
    });
    return false;
  };
  /**
   * What the note is seen between, for a drag: what floats over its bottom
   * does not count, as the pointer may well be beside that.
   */
  const dragEdges = () => ({
    top: options.typingArea?.now()?.top ?? 0,
    bottom: options.typingArea?.scroller?.()?.getBoundingClientRect().bottom ?? window.innerHeight,
  });
  /** The page scrolls to where the pointer of a drag is past its edge, faster the further. Returns whether it did. */
  const scrollTowards = ({ y }: WindowPoint): boolean => {
    const { top, bottom } = dragEdges();
    const past = Math.min(y - top, 0) + Math.max(y - bottom, 0);
    if (past === 0) return false;
    const by = Math.sign(past) * Math.min(Math.ceil(Math.abs(past) / 4), 40);
    const scroller = options.typingArea?.scroller?.() ?? document.scrollingElement;
    const before = scroller?.scrollTop;
    scroller?.scrollBy({ top: by, behavior: "instant" });
    return scroller?.scrollTop !== before;
  };
  const detachBlankSpace =
    options.blankSpace === undefined
      ? () => {}
      : attachBlankSpace(element, options.blankSpace, {
          onPress: pressBlank,
          onDrag: (point, moved) => {
            // An edit or a selection set meanwhile ended it.
            if (!pressing || composition !== undefined || draggedFrom === undefined) return;
            if (!scrollTowards(point) && !moved) return;
            const { top, bottom } = dragEdges();
            const y = Math.min(Math.max(point.y, top + 1), bottom - 1);
            goBeside({ x: point.x, y }, draggedFrom);
          },
          onRelease: pressEnded,
        });
  const lineOfTaskTag = (tag: HTMLElement): number | undefined => {
    const line = lineElementsOf(element).findIndex((candidate) => candidate.contains(tag));
    return line === -1 ? undefined : line;
  };
  const onClick = (event: MouseEvent) => {
    // A mouse opens a link that is read as a finger does (`attachTapping`, which knows a tap from resting on it), with no key held.
    const opened =
      reading && !pressedByFinger ? linkTap(element, event.target, onOpenLink, true) : undefined;
    if (opened !== undefined && !event.defaultPrevented) {
      event.preventDefault();
      opened();
      return;
    }
    const pressed = noteEmbeds.pressedAt(event.target);
    if (pressed !== undefined) {
      pressed(isCommandShiftOnly(event));
      return;
    }
    const tag = taskTagOf(event.target);
    const tagged = tag === null ? undefined : lineOfTaskTag(tag);
    if (tag !== null && tagged !== undefined && composition === undefined) {
      // A click a screen reader makes counts no presses.
      tasks?.choose(tagged, tag, event.detail > 0);
      return;
    }
    const table = tableToggledAt(element, event.target);
    if (table !== undefined) {
      void pressLine(table, toggleTable);
      return;
    }
    const section = sectionToggledAt(element, event.target) ?? noteEmbeds.foldedAt(event.target);
    if (section !== undefined) {
      // A finger's tap was taken already (`attachTapping`): this was a long press.
      const isLongPress = event instanceof PointerEvent && event.pointerType === "touch";
      if (!isLongPress) void pressFold(section);
      return;
    }
    if (event.target instanceof Element && event.target.closest(`.${CALLOUT_TOGGLE_CLASS}`)) {
      const title = calloutToggledAt(element, event.target);
      if (title !== undefined) void pressFold(title);
      return;
    }
    const button = copyButtonOf(event.target);
    const opening = button?.parentElement?.querySelector(`.${LINE_CLASS}`);
    if (opening == null) return;
    const line = lineElementsOf(element).findIndex((candidate) => candidate === opening);
    const code = codeBlockContent(state.note, line);
    void fromPromise(
      () => navigator.clipboard.writeText(code),
      (cause) => new ClipboardWriteFailed(cause),
    ).then((result) =>
      match(result, {
        Ok: () => {},
        // No message for a failed write: the note is unchanged, nothing is
        // left to undo, and pressing the button again retries.
        Err: ({ error }) => match(error, { ClipboardWriteFailed: () => {} }),
      }),
    );
  };
  /** The browser found what was looked for in the page where it is folded away. */
  const onFound = (event: Event) => {
    const embed = noteEmbeds.foundIn(event.target);
    if (embed !== undefined) {
      if (folds.folded.has(embed)) setFolds(toggleFold(folds, embed));
      caret.update();
      return;
    }
    const line = lineFoundIn(element, event.target);
    if (line === undefined) return;
    setFolds(unfoldFor(folds, caretAt(line, 0)));
    caret.update();
  };
  element.addEventListener("pointerdown", onPointerDown);
  element.addEventListener("mousedown", onMouseDown);
  element.addEventListener("click", onClick);
  element.addEventListener("beforematch", onFound);

  const view: EditorView = {
    element,
    content,
    state: () => state,
    text: content.text,
    select,
    onLineLeft: (listener) => {
      lineLeftListeners.add(listener);
      return () => lineLeftListeners.delete(listener);
    },
    refreshTaskTags: () => refreshAroundText(),
    lineOfTaskTag,
    canChooseTask: () => !reading && composition === undefined && tagAtCaret() !== undefined,
    chooseTask,
    setReadOnly,
    setReading,
    beginWriting,
    focus: () => {
      element.focus({ preventScroll: reading });
      if (reading) return;
      select(state.selection);
    },
    placeCaretAt: (point) => {
      // Safari got it late.
      const at =
        point !== undefined && "caretPositionFromPoint" in document
          ? document.caretPositionFromPoint(point.x, point.y)
          : null;
      const position = at === null ? undefined : positionFromDom(element, at.offsetNode, at.offset);
      const place = position ?? selectAll(state).selection.focus;
      select({ anchor: place, focus: place });
      if (position === undefined) caret.follow();
    },
    insertImages: (embeds, point) => void insertImages(embeds, point),
    showImagePlace,
    moved: () => suggestions.moved(),
    folds: () => folds,
    folding,
    outline: () => {
      const headings = headingsOf(state.note);
      const top = sight.lineAt(HEADING_BELOW + HEADING_SEEN);
      return { headings, current: top === undefined ? undefined : headingAt(headings, top) };
    },
    showHeading: (line) => {
      view.unfoldAt({ line, column: 0 });
      sight.show({ position: { line, column: 0 }, below: HEADING_BELOW });
    },
    unfoldAt: ({ line, column }) => {
      if (composition !== undefined) return;
      setFolds(unfoldFor(folds, caretAt(line, column)));
      caret.update();
    },
    drawsNoteAt: (line) => noteEmbeds.at(state.note, line) !== undefined,
    tables: () => tables,
    place: sight.place,
    showPlace: sight.show,
    composing: () => composition !== undefined,
    endComposition: finishComposing,
    showsSelectionSource: () => selectionSourceShown && !reading,
    pressing: () => pressing,
    quietTitle,
    settled,
    destroy: () => {
      destroyed = true;
      foldMotion.finish();
      dropHeld();
      shared.leave();
      handled();
      detachBlankSpace();
      detachInput();
      suggestions.destroy();
      images.destroy();
      noteEmbeds.destroy();
      pins.destroy();
      detachLinkOpening();
      detachTapping();
      detachLinkPreview();
      element.removeEventListener("focus", onFocus);
      element.removeEventListener("blur", onBlur);
      element.removeEventListener("mousedown", onPress, { capture: true });
      element.removeEventListener("keydown", onKey, { capture: true });
      element.removeEventListener("keyup", onKeyUp);
      element.removeEventListener("blur", onKeyUp);
      element.removeEventListener("scroll", onFocusChange, { capture: true });
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("mousedown", onMouseDown);
      element.removeEventListener("click", onClick);
      element.removeEventListener("beforematch", onFound);
      caret.destroy();
      dropLine.hide();
      lineLeftListeners.clear();
      container.remove();
    },
  };
  return view;
};
