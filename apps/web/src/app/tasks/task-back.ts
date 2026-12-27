import { useRouteContext, useRouter } from "@tanstack/react-router";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { addressOf } from "../panes/pane-address.ts";
import { taskPageAt } from "../panes/panes.tsx";
import { useFolderStates } from "./linked-folders.ts";
import { useTasks } from "./task-store.ts";

/**
 * Goes back from the page of the task `id` (任務內頁) to where it was opened.
 * With no page before it, opened from its address, up to the task above it,
 * its main note (主筆記) when it has one, or else to the task page (任務頁).
 */
export const useTaskBack = (): ((id: string) => void) => {
  const router = useRouter();
  const { listEntry } = useRouteContext({ from: "__root__" });
  const { file } = useTasks();
  const stateOf = useFolderStates();
  const above = (id: string): PaneItem => {
    const parentId = file.tasks.find((task) => task.id === id)?.parent;
    const parent = file.tasks.find((task) => task.id === parentId && !task.deleted);
    if (parent === undefined) return taskPageAt(undefined);
    const state = stateOf(parent);
    return state?._tag === "Opens" ? { kind: "file", path: state.mainNote } : taskPageAt(parent.id);
  };
  return (id) => listEntry.goBackOr(router.buildLocation(addressOf(above(id))).href);
};
