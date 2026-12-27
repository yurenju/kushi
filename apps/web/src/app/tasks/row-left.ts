/** Where a page was left for the page of a task on it (任務內頁), for the way back. */
import { useRouter } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";
import { keyOf } from "../panes/entry-state.ts";
import { focusOnPage } from "../shell/page-focus.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { rowIdOf, type TaskPlace } from "./task-focus.ts";
import { useTaskStore } from "./task-store.ts";
import { taskTitleId } from "./task-title.tsx";

/** The row a page was left from, and how far the page was scrolled. */
export type RowLeft = {
  readonly taskId: string;
  /** As in `TaskListProps`. */
  readonly within: string | undefined;
  readonly top: number;
};

/** The ID of the task whose row is about to be come back to (`useRowLeft`), if any, for what has to be open for it to be there. */
export const useRowToComeBackTo = (): string | undefined => {
  const router = useRouter();
  const { rowsLeft } = useTaskStore();
  const [taskId] = useState(() => {
    const key = keyOf(router.history.location.state);
    return key === undefined ? undefined : rowsLeft.get(key)?.taskId;
  });
  return taskId;
};

/**
 * For a page that lists tasks in the phone layout: come back to from the page
 * of one, it is scrolled to where it was, and the focus is on that row.
 * Returns what to call as it is left for one.
 */
export const useRowLeft = (place: TaskPlace): ((taskId: string, within?: string) => void) => {
  const router = useRouter();
  const { rowsLeft } = useTaskStore();
  useLayoutEffect(() => {
    const key = keyOf(router.history.location.state);
    const left = key === undefined ? undefined : rowsLeft.get(key);
    if (key === undefined || left === undefined) return undefined;
    // Only this once: not again as the page is drawn anew.
    queueMicrotask(() => rowsLeft.delete(key));
    if (!inPhoneLayout()) return undefined;
    const row = document.getElementById(taskTitleId(rowIdOf(place, left.taskId, left.within)));
    const goBack = () => {
      scrollTo({ top: left.top, behavior: "instant" });
      // The note's text under the tasks may not be there yet, and the page shorter than it was.
      row?.scrollIntoView({ block: "nearest", behavior: "instant" });
    };
    // The page's heading may have it by now, as when the page is opened.
    if (document.activeElement instanceof HTMLHeadingElement) row?.focus({ preventScroll: true });
    else focusOnPage(row);
    goBack();
    // The router puts every page it comes to at its top, once it is drawn.
    const stop = router.subscribe("onRendered", () => {
      stop();
      goBack();
    });
    return stop;
  }, [router, rowsLeft, place]);
  return (taskId, within) => {
    const key = keyOf(router.history.location.state);
    if (key !== undefined) rowsLeft.set(key, { taskId, within, top: scrollY });
  };
};
