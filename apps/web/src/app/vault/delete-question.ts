import { filesIn, type NotePath, type VaultFolder } from "@kushi/core/core/vault/index.ts";
import { shownName } from "./moving.ts";
import { deletingMessages } from "./deleting.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What the delete dialog asks about: the files that would go, and how it words that. */
export type DeleteQuestion = {
  /** Every file that would be deleted; links between them do not count. */
  readonly targets: readonly NotePath[];
  readonly title: string;
  /** What the warning says before listing the `count` notes that link to `targets`. */
  readonly linkedFrom: (count: number) => string;
  /** What a screen reader is told when every note was read and none does; the screen shows nothing. */
  readonly notLinked: string;
};

/** Asks about deleting the one file at `path`. */
export const aboutFile = (path: NotePath): DeleteQuestion => ({
  targets: [path],
  title: t(deletingMessages.file, { name: shownName(path) }),
  linkedFrom: (count) => t(deletingMessages.linkedToFile, { count }),
  notLinked: t(deletingMessages.fileNotLinked),
});

/** Asks about deleting `folder`, as listed now, with every file in it. */
export const aboutFolder = (folder: VaultFolder): DeleteQuestion => {
  const targets = filesIn(folder.children).map((file) => file.path);
  const { name } = folder;
  return {
    targets,
    title:
      targets.length === 0
        ? t(deletingMessages.emptyFolder, { name })
        : t(deletingMessages.folder, { name, count: targets.length }),
    linkedFrom: (count) => t(deletingMessages.linkedIntoFolder, { count }),
    notLinked: t(deletingMessages.folderNotLinked),
  };
};
