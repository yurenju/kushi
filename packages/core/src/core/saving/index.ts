export {
  AUTOSAVE_DELAY_MS,
  type Autosave,
  CANVAS_AUTOSAVE,
  type Clock,
  createAutosave,
} from "./autosave.ts";
export { type AutosaveGroup, createAutosaveGroup, type TrackedAutosave } from "./autosave-group.ts";
export {
  decideSave,
  makeNote,
  type NoteMerger,
  notWritten,
  openForEditing,
  type SaveDecision,
  type SavedNote,
  type SaveError,
  type SaveOutcome,
  restoreNote,
  saveNote,
} from "./note-save.ts";
export type { CopyMark } from "./copy-mark.ts";
export { conflictCopyName, type CopyNaming, isConflictCopyName, stampOf } from "./conflict-copy.ts";
