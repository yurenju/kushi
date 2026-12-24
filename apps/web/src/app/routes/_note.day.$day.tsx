import { createFileRoute } from "@tanstack/react-router";

/** `/day/<YYYY-MM-DD>` (ADR 0004): a day with no daily note yet, which `_note.tsx` shows. */
export const Route = createFileRoute("/_note/day/$day")({});
