import type { VaultFiles } from "../../core/links/index.ts";
import { childPath, type NotePath } from "../../core/vault/index.ts";
import { rewriteLinks } from "./link-rewrite.ts";

/** Where a description's (說明) links are written from, as far as resolving them goes: a file at the vault's root. No file of that name is ever made. */
export const DESCRIPTION_AT = childPath(undefined, ".task-description");

/** `description` as it is to be in the note at `path`: its links, written from the vault's root, point to the same of `files`. */
export const descriptionAt = (files: VaultFiles, path: NotePath, description: string): string => {
  const plan = { before: files, after: files, moves: new Map([[DESCRIPTION_AT, path]]) };
  const [rewritten] = rewriteLinks(plan, [{ path: DESCRIPTION_AT, text: description }]);
  return rewritten?.text ?? description;
};
