// Its own file: the code of the task page is to be not loaded yet.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { clickBeside, editorIn, panes, shown, textIn } from "./panes-testing.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { showFileTreeIn, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

test("a task to be opened in a pane left before the code of its page is there does not take the focus", async () => {
  showFileTreeIn("筆記庫");
  const vault = vaultOf({
    [taskStorePath]: tasksFileText([storedTask("去旅行", { folder: "旅行" })]),
    "旅行/日程.md": "",
  });
  await openAppOn(vault, "/n/想法.md");
  await expect.poll(() => textIn("想法")).toContain("想法");
  const editor = editorIn("想法");
  let wasLoading: boolean | undefined;
  /** As soon as the pane beside is there, the person goes on in the first. */
  const watch = new MutationObserver(() => {
    if (wasLoading !== undefined || panes().length < 2) return;
    wasLoading = document.querySelector(".task-page") === null;
    editor.focus();
  });
  watch.observe(document.body, { childList: true, subtree: true });
  await clickBeside(page.getByRole("button", { name: /^去旅行/u }));
  await expect.poll(shown).toEqual(["「想法」", "任務"]);
  watch.disconnect();
  expect(wasLoading).toBe(true);
  await expect.poll(() => panes()[1]?.querySelector(".task-title")?.textContent).toBe("去旅行");
  await userEvent.keyboard("寫");
  expect(document.activeElement).toBe(editor);
  expect(shown()).toEqual(["「想法」", "任務"]);
  expect(textIn("想法")).toContain("寫");
  expect(document.querySelectorAll(".task-row[data-expanded]")).toHaveLength(0);
});
