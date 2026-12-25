import { createFileRoute } from "@tanstack/react-router";
import { TaskPage } from "../panes/pages.ts";

/** The task page (任務頁) of the vault open, which the pane in use shows. */
export const Route = createFileRoute("/tasks")({
  /** `open`: the ID of a task to open with the page. */
  validateSearch: ({ open }): { readonly open?: string | undefined } =>
    typeof open === "string" ? { open } : {},
  component: TaskPage,
});
