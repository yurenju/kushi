import { createFileRoute } from "@tanstack/react-router";
import { TrashPage } from "../panes/pages.ts";

/** The trash (垃圾桶) of the vault open, which the pane in use shows. */
export const Route = createFileRoute("/trash")({ component: TrashPage });
