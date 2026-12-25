import type { CopyMark } from "@kushi/core/core/saving/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { fileNameMessages } from "./file-names.messages.ts";

/** What a conflict copy's name has after the note's, in the interface's language. */
export const copyMark: CopyMark = (when) => t(fileNameMessages.conflictMark, { when });

/** What the name of a copy made by importing has after the file's own, in the interface's language. */
export const importMark: CopyMark = (when) => t(fileNameMessages.importMark, { when });
