import { filesIn, type NotePath, type VaultFolder } from "@kushi/core/core/vault/index.ts";
import type { TaskLoss } from "@kushi/core/editor/core/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { shownName } from "./moving.ts";
import { deletingMessages } from "./deleting.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What the delete dialog asks about: the files that would go, and how it words that. */
export type DeleteQuestion = {
  /** Every file that would be deleted; links between them do not count. */
  readonly targets: readonly NotePath[];
  /** The folder that would go with them; undefined for a file alone. */
  readonly folder: NotePath | undefined;
  readonly title: string;
  /** What the warning says before listing the `count` notes that link to `targets`. */
  readonly linkedFrom: (count: number) => string;
  /** The same before the `count` canvases that use `targets`. */
  readonly usedOnCanvases: (count: number) => string;
  /** The same before the `count` tasks that lose `loses`. */
  readonly usedByTasks: (loses: TaskLoss, count: number) => string;
  /** What is said of the `count` of `targets` that are published (發布). */
  readonly published: (count: number) => string;
  /** What a screen reader is told when all was read and nothing uses it; the screen shows nothing. */
  readonly notUsed: string;
};

/** What is said of the `count` tasks whose folder, or main note, goes. */
const lostWith = (loses: Exclude<TaskLoss, "links">, count: number): string => {
  switch (loses) {
    case "folder":
      return t(deletingMessages.tasksOfFolder, { count });
    case "folderInside":
      return t(deletingMessages.tasksOfFolderInside, { count });
    case "mainNote":
      return t(deletingMessages.taskOfMainNote);
    default:
      return unreachable(loses);
  }
};

/** Asks about deleting the one file at `path`. */
export const aboutFile = (path: NotePath): DeleteQuestion => ({
  targets: [path],
  folder: undefined,
  title: t(deletingMessages.file, { name: shownName(path) }),
  linkedFrom: (count) => t(deletingMessages.linkedToFile, { count }),
  usedOnCanvases: (count) => t(deletingMessages.canvasesUseFile, { count }),
  usedByTasks: (loses, count) =>
    loses === "links" ? t(deletingMessages.tasksLinkToFile, { count }) : lostWith(loses, count),
  published: () => t(deletingMessages.publishedFile),
  notUsed: t(deletingMessages.fileNotUsed),
});

/** Asks about deleting `folder`, as listed now, with every file in it. */
export const aboutFolder = (folder: VaultFolder): DeleteQuestion => {
  const targets = filesIn(folder.children).map((file) => file.path);
  const { name } = folder;
  return {
    targets,
    folder: folder.path,
    title:
      targets.length === 0
        ? t(deletingMessages.emptyFolder, { name })
        : t(deletingMessages.folder, { name, count: targets.length }),
    linkedFrom: (count) => t(deletingMessages.linkedIntoFolder, { count }),
    usedOnCanvases: (count) => t(deletingMessages.canvasesUseFolder, { count }),
    usedByTasks: (loses, count) =>
      loses === "links"
        ? t(deletingMessages.tasksLinkIntoFolder, { count })
        : lostWith(loses, count),
    published: (count) => t(deletingMessages.publishedInFolder, { count }),
    notUsed: t(deletingMessages.folderNotUsed),
  };
};
