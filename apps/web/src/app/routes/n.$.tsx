import { createFileRoute } from "@tanstack/react-router";
import { NoteOrDay } from "../panes/pages.ts";

/** `/n/<note path>` (ADR 0004): the note or the canvas (白板) there, which the pane in use shows. */
export const Route = createFileRoute("/n/$")({ component: NoteOrDay });
