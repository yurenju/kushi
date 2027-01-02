import { createFileRoute } from "@tanstack/react-router";
import { TrashPage } from "../panes/pages.ts";

/** `/trash/<ID>`: one deleted file, to look at before it is restored, which the pane in use shows. */
export const Route = createFileRoute("/trash_/$id")({ component: TrashPage });
