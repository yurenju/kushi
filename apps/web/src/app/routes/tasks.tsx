import { createFileRoute } from "@tanstack/react-router";
import { TaskPage } from "../tasks/task-page.tsx";

/** The task page (任務頁) of the vault open, in the main area. */
const Tasks = () => {
  const { clock } = Route.useRouteContext();
  const { open } = Route.useSearch();
  return <TaskPage clock={clock} open={open} />;
};

export const Route = createFileRoute("/tasks")({
  component: Tasks,
  /** `open`: the ID of a task to open with the page. */
  validateSearch: ({ open }): { readonly open?: string | undefined } =>
    typeof open === "string" ? { open } : {},
});
