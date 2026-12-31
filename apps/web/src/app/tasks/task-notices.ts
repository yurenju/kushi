/** What is said of what came of changing the tasks. */
import { taskName } from "@kushi/core/core/tasks/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { TaskNews } from "@kushi/core/workflows/tasks/task-news.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import type { NoticeAction, Notices } from "../notice/notices.ts";
import { tasksMessages } from "./tasks.messages.ts";

const NOT_SAVED = "tasks-not-saved";
const KEPT_IN_COPY = "tasks-kept-in-copy";

/** Says in `notices` what a workflow tells of the tasks. */
export const taskNoticesIn = (notices: Notices): ((news: TaskNews) => void) => {
  const close = (key: string): NoticeAction => ({
    label: t(commonMessages.close),
    run: () => notices.dismiss(key),
  });
  return (news) =>
    match(news, {
      NotSaved: ({ tryAgain, discard }) =>
        notices.show({
          key: NOT_SAVED,
          tone: "danger",
          text: t(tasksMessages.notSaved),
          actions: [
            { label: t(commonMessages.tryAgain), run: tryAgain },
            ...(discard === undefined ? [] : [{ label: t(tasksMessages.discard), run: discard }]),
          ],
        }),
      NotSavedOver: () => notices.dismiss(NOT_SAVED),
      KeptInCopy: ({ copy }) =>
        notices.show({
          key: KEPT_IN_COPY,
          tone: "warn",
          text: t(tasksMessages.keptInCopy, { copy }),
          actions: [close(KEPT_IN_COPY)],
        }),
      BackWithoutFolder: ({ task, other }) => {
        const key = `task-back-unlinked-${task.id}`;
        notices.show({
          key,
          tone: "warn",
          text: t(tasksMessages.backWithoutFolder, {
            title: taskName(task),
            folder: task.folder ?? "",
            other: taskName(other),
          }),
          actions: [close(key)],
        });
      },
    });
};
