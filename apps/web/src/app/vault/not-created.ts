import {
  type CreateNoteError,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { type Notices, showClosableWarning } from "../notice/notices.ts";
import { namingMessages } from "./naming.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** Says the note at `path` was not created; it stays until closed. */
export const showNotCreated = (notices: Notices, path: NotePath, error: CreateNoteError) => {
  const name = withoutNoteExtension(nameOf(path));
  const text = match(error, {
    AlreadyExists: (): string => t(namingMessages.notMadeExists, { name }),
    FileNotFound: () => t(namingMessages.notMadeInFile, { name }),
    NoteTooLarge: () => t(namingMessages.notMade, { name }),
    VaultAccessFailed: () => t(namingMessages.notMade, { name }),
  });
  showClosableWarning(notices, `not-created:${path}`, text);
};
