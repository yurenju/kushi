import { field } from "../field.ts";
import { failureFields } from "./failure.ts";

/**
 * An image of the vault converted to WebP (轉成 WebP) in the app: a new file, with the links to it, in place of the old one.
 * Or that undone, or made again: one of the two back from the trash, in place of the other.
 */
export const imageConverted = {
  /** `undo`: the original in place of the WebP (復原). `redo`: the WebP again. None: converted. */
  way: field.optional(field.oneOf(["undo", "redo"])),
  /**
   * `converted`: done, whichever `way`. `kept`: the new file is there, but the old one stayed. `failed`: nothing
   * changed. `why` or `error` tells the reason.
   */
  outcome: field.oneOf(["converted", "kept", "failed"]),
  ...failureFields,
  /**
   * Something may still use the old one, in notes and canvases (`links`) or
   * `tasks`; the new file or the tasks did not get to the server; or that
   * was not reached to begin with.
   */
  why: field.optional(field.oneOf(["links", "tasks", "notOnServer", "offline"])),
  path: field.path,
  /** The new file, or the one put back; none when it was not stored. */
  to: field.optional(field.path),
  /** How large the WebP is. */
  bytes: field.number,
  /** How many notes and canvases had their links rewritten, and how many could not. */
  rewritten: field.number,
  notRewritten: field.number,
  durationMs: field.number,
  /**
   * Writing what was typed and, with a server, getting in line with it;
   * storing the new file or putting it back from the trash (`store`), rewriting the links, getting in line again and
   * looking for links left (`check`), then the old one into the trash.
   */
  steps: field.optional(field.steps(["save", "store", "links", "check", "trash"])),
};
