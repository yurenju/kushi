import { createFileRoute } from "@tanstack/react-router";
import { monthSearchOf } from "../panes/month-item.ts";
import { MonthPage } from "../panes/pages.ts";

/** `/month/<YYYY-MM>` (ADR 0004): 一個月, which the pane in use shows; `?day=` is the day chosen in it. */
export const Route = createFileRoute("/month/$month")({
  validateSearch: monthSearchOf,
  component: MonthPage,
});
