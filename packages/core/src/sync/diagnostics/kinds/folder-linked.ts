import { field } from "../field.ts";

/** A task linked to a folder (連結目錄) as chosen, until its main note (主筆記) can open. */
export const folderLinked = {
  outcome: field.oneOf(["linked", "failed"]),
  /**
   * `newFolder`: the folder was made, with its main note. `newNote`: a main
   * note was made in a folder there. `mainNote`: it was there. `rename`: one of
   * the folder's notes was renamed to be it, which only older versions did.
   */
  how: field.oneOf(["newFolder", "newNote", "rename", "mainNote"]),
  /**
   * Why it failed. None when a defect stopped it, which `UncaughtException` tells of, or renaming
   * the note did, which `EntryMoved` does.
   */
  error: field.optional(field.errorTag),
  /** The main note. */
  path: field.path,
  durationMs: field.number,
  /**
   * Renaming the note (`how`); reading the tasks and writing what was typed; finding the new folder
   * a name not taken, or the main note in one there; writing the main note, and reading it again where it is open; linking the task.
   */
  steps: field.optional(field.steps(["rename", "tasks", "place", "write", "link"])),
};
