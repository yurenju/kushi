import { createFileRoute } from "@tanstack/react-router";

/** `/n/<note path>` (ADR 0004): the note there, which `_note.tsx` shows. */
export const Route = createFileRoute("/_note/n/$")({ component: () => null });
