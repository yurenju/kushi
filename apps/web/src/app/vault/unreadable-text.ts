import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { unreadableFileMessages } from "./unreadable-file.messages.ts";

/** What is wrong with a file of Kushi's own: not JSON, or not as it should be `where`. */
type Problem =
  | { readonly _tag: "NotJson" }
  | { readonly _tag: "Malformed"; readonly where: string };

const MESSAGES = {
  settings: {
    notJson: unreadableFileMessages.settingsNotJson,
    malformed: unreadableFileMessages.settingsMalformed,
    malformedAt: unreadableFileMessages.settingsMalformedAt,
  },
  tasks: {
    notJson: unreadableFileMessages.tasksNotJson,
    malformed: unreadableFileMessages.tasksMalformed,
    malformedAt: unreadableFileMessages.tasksMalformedAt,
  },
};

/** Says that Kushi's own `file`, at `path`, cannot be read, why, and what comes of it. */
export const unreadableText = (
  file: keyof typeof MESSAGES,
  path: NotePath,
  problem: Problem,
): string => {
  const messages = MESSAGES[file];
  if (problem._tag === "NotJson") return t(messages.notJson, { path });
  const { where } = problem;
  return where === "" ? t(messages.malformed, { path }) : t(messages.malformedAt, { path, where });
};
