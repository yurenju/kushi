/** What is said of what came of changing the tasks. */
import { taskName } from "@kushi/core/core/tasks/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { TaskNews } from "@kushi/core/workflows/tasks/task-news.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { type Notices, showClosableWarning } from "../notice/notices.ts";
import { tasksMessages } from "./tasks.messages.ts";

const NOT_SAVED = "tasks-not-saved";
const KEPT_IN_COPY = "tasks-kept-in-copy";

/** Says in `notices` what a workflow tells of the tasks. */
export const taskNoticesIn =
  (notices: Notices) =>
  (news: TaskNews): void =>
    match(news, {
      SaveFailed: ({ tryAgain, drop }) =>
        notices.show({
          key: NOT_SAVED,
          tone: "danger",
          text: t(tasksMessages.notSaved),
          actions: [
            { label: t(commonMessages.tryAgain), run: tryAgain },
            ...(drop === undefined ? [] : [{ label: t(tasksMessages.discard), run: drop }]),
          ],
        }),
      SaveFailureOver: () => notices.dismiss(NOT_SAVED),
      KeptInCopy: ({ copy }) =>
        showClosableWarning(notices, KEPT_IN_COPY, t(tasksMessages.keptInCopy, { copy })),
      BackWithoutFolder: ({ task, other }) =>
        showClosableWarning(
          notices,
          `task-back-unlinked-${task.id}`,
          t(tasksMessages.backWithoutFolder, {
            title: taskName(task),
            folder: task.folder ?? "",
            other: taskName(other),
          }),
        ),
    });
