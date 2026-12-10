export {
  applyCommand,
  type Command,
  createState,
  type Edit,
  type EditorState,
  type LineChange,
  selectAll,
  selectedText,
  setSelection,
} from "./commands.ts";
export {
  type NoteText,
  type Line,
  type LineEnding,
  lineCount,
  lineText,
  parseNoteText,
  serializeNoteText,
} from "./note-text.ts";
export {
  describeLine,
  headingMarkEnd,
  type HeadingLevel,
  type InlineStyle,
  type LineDescription,
  type Span,
  type SpanRole,
} from "./line-description.ts";
export { caret, isCollapsed, orderedRange, type Position, type Selection } from "./selection.ts";
export {
  initialKeyboardGuess,
  type KeyboardGuess,
  type KeyboardSignal,
  keyboardInset,
  observeKeyboard,
  type TapAction,
  tapAction,
  virtualKeyboardShown,
} from "./keyboard-guess.ts";
