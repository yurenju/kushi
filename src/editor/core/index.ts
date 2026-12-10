export {
  applyCommand,
  type Command,
  createState,
  type Edit,
  type EditorState,
  type LineChange,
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
  describeDocument,
  describeLine,
  type HeadingLevel,
  type InlineStyle,
  type LineDescription,
  type Span,
  type SpanRole,
} from "./line-description.ts";
export {
  caret,
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
} from "./selection.ts";
