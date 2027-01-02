import { createFileRoute } from "@tanstack/react-router";
import { historySearchOf } from "../panes/history-item.ts";
import { HistoryPage } from "../panes/pages.ts";

/** `/history/<note path>`: the change history (修改紀錄) of the note there, which the pane in use shows. */
export const Route = createFileRoute("/history/$")({
  validateSearch: historySearchOf,
  component: HistoryPage,
});
