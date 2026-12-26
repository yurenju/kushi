import { field } from "../field.ts";
import { failureFields } from "./failure.ts";

/** Finding the notes, canvases (白板) and tasks that use what is about to be deleted, while the dialog asks about it. */
export const linksChecked = {
  /** `left`: the dialog was closed before it was done. `failed`: a defect stopped it. */
  outcome: field.oneOf(["checked", "left", "failed"]),
  /**
   * `index`: the server's link index (連結索引) told which notes to read.
   * `reading`: every note was read, as the vault has no index to ask, the
   * index took too long, or could not be asked (`error`).
   */
  how: field.oneOf(["index", "reading"]),
  ...failureFields,
  /** How many files are to be deleted. */
  files: field.number,
  /** How many notes the vault has besides them. */
  notes: field.number,
  /** How many of those were to be read. */
  toRead: field.number,
  /** How many of those could not be read. */
  unread: field.number,
  /** How many link there. */
  linking: field.number,
  /** How many canvases the vault has besides them, how many of those could not be read as one, and how many use them. */
  canvases: field.optional(field.number),
  unreadCanvases: field.optional(field.number),
  usingCanvases: field.optional(field.number),
  /** How many tasks use them; left out when the tasks could not be read. */
  usingTasks: field.optional(field.number),
  durationMs: field.number,
  /**
   * Waiting for a listing going on, asking the index, then reading notes and looking at their
   * links. The canvases and the tasks are looked at meanwhile: `others` is what they take after that.
   */
  steps: field.optional(field.steps(["list", "index", "read", "others"])),
};
