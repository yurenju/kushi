// A vault still open here once this device forgot it, the person having
// signed out in another window: nothing of it is kept again.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { settled } from "./canvas/snapshot.ts";
import { BOARD_PATH } from "./canvas-testing.ts";
import {
  clickBeside,
  editorAt,
  linesIn,
  panes,
  renameRow,
  shown,
  treeRow,
} from "./panes-testing.ts";
import { forgetVaults } from "./storage/local-settings.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { subfolderChip, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const TRIP = storedTask("旅行", { folder: "專案/旅行" });
const TICKET = storedTask("買票", { parent: TRIP.id });
const FILES = {
  "甲.md": `- [ ] 買票 ^${TICKET.id}`,
  "乙.md": "# 乙文\n字",
  "專案/旅行/README.md": "旅行的",
  [taskStorePath]: tasksFileText([TRIP, TICKET, storedTask("訂座", { parent: TICKET.id })]),
  [BOARD_PATH]: JSON.stringify({
    nodes: [{ id: "茶", type: "text", text: "茶", x: 0, y: 0, width: 160, height: 100 }],
  }),
};

/** What is kept of the vault, by the first part of each key. */
const keptOf = () =>
  [localStorage, sessionStorage]
    .flatMap((storage) => Object.keys(storage))
    .filter((key) => key.includes(":筆記庫"))
    .map((key) => key.slice(0, key.indexOf(":")))
    .toSorted();

test.each([
  {
    title: "forgotten, nothing is kept, whatever is done in it",
    forgets: () => forgetVaults(["另一個"]),
    kept: [],
  },
  {
    title: "forgotten but for this one, all is kept as ever",
    forgets: () => forgetVaults(["筆記庫"]),
    kept: [
      "kushi-canvas-place",
      "kushi-expanded-folders",
      "kushi-filter-folder",
      "kushi-folded-tasks",
      "kushi-matched-task-lines",
      "kushi-note-folds",
      "kushi-note-places",
      "kushi-panes",
      "kushi-panes",
      "kushi-recent-notes",
      "kushi-sidebar-view",
    ],
  },
])("$title", async ({ forgets, kept }) => {
  await openAppOn(vaultOf(FILES), "/n/專案/旅行/README.md");
  const fold = page.getByRole("button", { name: "「買票」的子任務" });
  await expect.element(fold).toBeVisible();
  forgets();
  await userEvent.click(fold);
  await userEvent.click(subfolderChip("專案"));
  await userEvent.click(page.getByRole("button", { name: "瀏覽目錄…" }));
  await userEvent.click(treeRow("圖"));
  await userEvent.click(treeRow("甲"));
  await expect.poll(() => linesIn(0)).toEqual(["- [ ] 買票"]);
  await userEvent.click(editorAt(0));
  await userEvent.click(treeRow("乙"));
  await expect.poll(() => linesIn(0)).toEqual(["# 乙文", "字"]);
  await userEvent.click(page.getByRole("button", { name: "乙文", exact: true }));
  await clickBeside(treeRow("板.canvas"));
  await expect.poll(shown).toEqual(["乙", "「板.canvas」"]);
  await expect.poll(() => panes()[1]?.querySelector(".canvas-pane")).not.toBeNull();
  await settled();
  await renameRow("板.canvas", "圖.canvas");
  await expect.poll(shown).toEqual(["乙", "「圖.canvas」"]);
  window.dispatchEvent(new Event("pagehide"));
  expect(keptOf()).toEqual(kept);
});
