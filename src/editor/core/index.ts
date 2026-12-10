export {
  applyCommand,
  type Command,
  createState,
  type Edit,
  type EditorState,
  indentsItems,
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
  type BlockKind,
  type BlockLine,
  type BlockPart,
  codeBlockContent,
  scanBlocks,
} from "./blocks.ts";
export {
  DEFAULT_INDENT_UNIT,
  describeLine,
  headingMarkEnd,
  openingMarkEnd,
  listIndentUnit,
  type HeadingLevel,
  type InlineStyle,
  type Link,
  type LineDescription,
  type Span,
  type SpanRole,
  type TextRange,
} from "./line-description.ts";
export { describeNoteLine, type NoteContext, noteContextOf } from "./note-context.ts";
export {
  openingMarkLineStart,
  openingMarkEndAt,
  linesShowingSource,
  stepInOpeningMark,
} from "./heading-motion.ts";
export {
  caret,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
  selectionTouches,
} from "./selection.ts";
