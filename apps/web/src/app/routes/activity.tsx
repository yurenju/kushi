import { createFileRoute } from "@tanstack/react-router";
import { ActivityPage } from "../panes/pages.ts";

/** The activity log (活動紀錄) of the vault open, which the pane in use shows. */
export const Route = createFileRoute("/activity")({ component: ActivityPage });
