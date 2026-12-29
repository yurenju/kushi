import { createFileRoute } from "@tanstack/react-router";
import { WeekPage } from "../panes/pages.ts";

/** `/week/<YYYY-MM-DD>` (ADR 0004): 一週, the week that day is in, which the pane in use shows. */
export const Route = createFileRoute("/week/$day")({ component: WeekPage });
