import { createFileRoute } from "@tanstack/react-router";
import { TaskPage } from "../panes/pages.ts";

/**
 * `/tasks/<task ID>` (ADR 0004): one task, which the pane in use shows: on a
 * page of its own in the phone layout, and open in the list on a computer.
 */
export const Route = createFileRoute("/tasks_/$task")({ component: TaskPage });
