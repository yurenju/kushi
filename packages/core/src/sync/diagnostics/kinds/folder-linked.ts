import { field } from "../field.ts";
import { failureFields } from "./failure.ts";

/** A task linked to a folder (連結目錄) as chosen, until its main note (主筆記) can open. */
export const folderLinked = {
  outcome: field.oneOf(["linked", "failed"]),
  /**
   * `newFolder`: the folder was made, with its main note. `newNote`: a main
   * note was made in a folder there. `rename`: one of its notes was renamed
   * to be it. `mainNote`: it was there.
   */
  how: field.oneOf(["newFolder", "newNote", "rename", "mainNote"]),
  /** None when renaming the note failed: `EntryMoved` tells why. */
  ...failureFields,
  /** The main note. */
  path: field.path,
  durationMs: field.number,
  /**
   * Renaming the note; reading the tasks and writing what was typed; finding the new folder
   * a name not taken; writing the main note, and reading it again where it is open; linking the task.
   */
  steps: field.optional(field.steps(["rename", "tasks", "place", "write", "link"])),
};
