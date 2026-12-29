import { createFileRoute } from "@tanstack/react-router";
import { TaskPage } from "../panes/pages.ts";
import { taskRouteSearchOf } from "../panes/task-page-item.ts";

/** The task page (任務頁) of the vault open, which the pane in use shows. */
export const Route = createFileRoute("/tasks")({
  validateSearch: taskRouteSearchOf,
  component: TaskPage,
});
