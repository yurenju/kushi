import { createFileRoute } from "@tanstack/react-router";
import { NoteOrDay } from "../panes/pages.ts";

/** `/day/<YYYY-MM-DD>` (ADR 0004): a day with no daily note yet, which the pane in use shows. */
export const Route = createFileRoute("/day/$day")({ component: NoteOrDay });
