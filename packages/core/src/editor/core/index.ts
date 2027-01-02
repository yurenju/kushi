export {
  applyEditIntent,
  type EditIntent,
  createState,
  type Edit,
  type EditorState,
  imagePlaceIn,
  indentsItems,
  type LineChange,
  positionAfter,
  positionBefore,
  selectAll,
  selectedText,
  setSelection,
  withTaskToggled,
} from "./edit-intents.ts";
export {
  type AlignTaskLines,
  type ContentChange,
  type ContentInView,
  type ContentView,
  createNoteContent,
  type NoteContent,
  type TitleEdit,
} from "./note-content.ts";
export { cleanNoteTitle, noteTitleIn, noteTitleOf, withNoteTitle } from "./note-title.ts";
export {
  type ImageLinkFate,
  type ImageLinkFates,
  type ImagePlace,
  imagePlaceAt,
} from "./image-links.ts";
export { boundaries } from "./graphemes.ts";
export {
  type EmbedPlace,
  exactChange,
  imageEmbedsOn,
  type RemovedImage,
  withoutImage,
} from "./image-removal.ts";
export { createKeptHistories, type KeptHistories } from "./kept-histories.ts";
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
  sameBlockLine,
  scanBlocks,
} from "./blocks.ts";
export {
  changeBetween,
  foldablesIn,
  foldableOn,
  foldAround,
  foldHeadings,
  foldsAfter,
  foldsOnOpening,
  hiddenBetween,
  type NoteFolds,
  reachesInto,
  sectionOf,
  toggleFold,
  unfoldAllIn,
  unfoldFor,
  unfoldSections,
  withSections,
} from "./folds.ts";
export { type Foldable, outlineAt } from "./foldables.ts";
export { headingAt, headingsOf, type NoteHeading } from "./outline.ts";
export { keptFoldsOf, openWithFolds } from "./kept-folds.ts";
export type { Callout } from "./callouts.ts";
export { followSelection } from "./follow-change.ts";
export { embeddedPart } from "./embedded-part.ts";
export { type NoteEmbed, noteEmbedAt, sectionNames } from "./note-embeds.ts";
export { type LineRange, noteBody, sectionLines, topLines, wholeNote } from "./excerpt.ts";
export {
  type CalloutType,
  describeLine,
  type Embed,
  type ImageSize,
  embedsOf,
  isListLine,
  type HeadingLevel,
  type InlineStyle,
  type Link,
  type LineDescription,
  quoteDepthOf,
  type Span,
  type SpanRole,
  type TaskState,
  type TextRange,
} from "./line-description.ts";
export {
  isSourceShown,
  noTableSources,
  type TableSources,
  tableSourcesAfter,
  tablesShown,
  toggleTableSource,
} from "./table-sources.ts";
export {
  cellAt,
  cellEnd,
  cellStart,
  cellStops,
  nextRow,
  outsideTable,
  placeInTables,
  sameCell,
  tableOn,
} from "./table-cells.ts";
export { selectInTables, stepInTables, withinCell } from "./table-cells.ts";
export { closingPreview, wrappedRange } from "./wrapping.ts";
export { type LinkQuery, linkQueryAt } from "./link-completion.ts";
export { taskBoxOf } from "./list-editing.ts";
export {
  type Checkbox,
  checkboxOf,
  linesFinished,
  linkTask,
  parseNote,
  setTaskLines,
  type TaskLine,
  type TaskLineChange,
  taskIdOfLine,
  taskLinesOf,
  withLineReplaced,
  withTaskLinesSet,
} from "./task-lines.ts";
export {
  calloutOpeningAt,
  calloutsAround,
  calloutsOf,
  describeNoteLine,
  noteContextOf,
  tableAt,
  tablesOf,
} from "./note-context.ts";
export {
  type CellDescription,
  describeTableRow,
  type RowCell,
  rowCells,
  type RowDescription,
  type RowPart,
  type Table,
  type TableAlignment,
} from "./tables.ts";
export {
  hangingTextEnd,
  openingMarkLineStart,
  openingMarkEnd,
  linesShowingCalloutSource,
  linesShowingSource,
  stepInHangingText,
} from "./opening-mark.ts";
export {
  caret,
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
  selectionTouches,
} from "./selection.ts";
export {
  changesText,
  editKindOf,
  type EditKind,
  emptyHistory,
  type History,
  type OutsideStep,
  recordEdit,
  redo,
  STEP_PAUSE_MS,
  UNDO_STEP_LIMIT,
  undo,
  type RemovalStep,
} from "./history.ts";
export {
  canvasMoveOf,
  linkNameOf,
  linkNamesIn,
  linkReplacements,
  type Moves,
  type MovePlan,
  type NoteRewrite,
  type Replacement,
  rewriteLinks,
} from "./link-rewrite.ts";
export type { NoteToCheck } from "./link-sources.ts";
export { notesLinkingTo } from "./linking-notes.ts";
export { type CanvasAt, canvasesUsing } from "./canvases-using.ts";
export { type Deleting, type TaskLoss, type TaskUsing, tasksUsing } from "./tasks-using.ts";
export { type Preview, previewOf } from "./preview.ts";
export { replaceRanges, type ReplacementsFor } from "./replacing.ts";
export {
  type Appended,
  appendToSection,
  type Heading,
  InvalidHeading,
  parseHeading,
} from "./append.ts";
export {
  type Alignment,
  alignTaskLines,
  followTasks,
  knowing,
  type Matched,
  type MatchedTask,
  matchedIn,
  mergeByTasks,
  pastTexts,
  sayingAs,
} from "./align-tasks.ts";
export { DESCRIPTION_AT, descriptionAfterMove, descriptionAt } from "./task-description.ts";
export { mergeByProperties, type PropertyChange, withProperties } from "./properties.ts";
export {
  type Asked,
  type ArticleImage,
  type ImageContent,
  type Obstacle,
  type OtherTitle,
  type Publication,
  type PublicationOf,
  publicationOf,
  type FilledIn,
  filledIn,
  publishedAt,
  type PublishedArticle,
  type PublishedAt,
  unpublishingOf,
} from "./publication.ts";
export {
  findRepeatedWords,
  marksOf,
  nearestPlace,
  placesOfText,
  readLengthOf,
  type RepeatedWord,
  type RepeatedWordsOptions,
  selectedForPlaces,
  WORD_COLOURS,
  type WordPlace,
} from "./repeated-words.ts";
export { countNote, countSelected, countText, type TextCount } from "./word-count.ts";
