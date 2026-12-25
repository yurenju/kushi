// What is searched by name is made again only when a listing or a title
// changes, not with every change of the tasks or every note saved.
import { expect, test, vi } from "vitest";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { createAutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createNotices } from "../notice/notices.ts";
import { createVaultListing } from "../vault/vault-listing.ts";
import { createLinkedTasks } from "./linked-tasks.ts";
import { createMainNoteTitles } from "./main-note-titles.ts";
import { createTaskStore } from "./task-store.ts";
import { storedTask, tasksFileText, vaultOf } from "./testing.ts";

const README = notePath("專案/陽台種菜/README.md");

const opened = async () => {
  const garden = storedTask("陽台種菜", { folder: "專案/陽台種菜" });
  const other = storedTask("買土");
  const vault = vaultOf({ [README]: "", [taskStorePath]: tasksFileText([garden, other]) });
  const clock = createManualClock(new Date(2026, 11, 23, 9, 0));
  const listing = createVaultListing(vault);
  const store = createTaskStore({
    vault,
    clock,
    autosaves: createAutosaveGroup(),
    notices: createNotices(clock),
  });
  const titles = createMainNoteTitles({ store, listing });
  const told = vi.fn<() => void>();
  const stop = titles.subscribe(told);
  await Promise.all([listing.list(), store.read()]);
  told.mockClear();
  return { garden, other, listing, store, titles, told, stop };
};

test("the files stay the same while other tasks change, this one's status does, and a note is saved", async () => {
  const { garden, other, listing, store, titles, told } = await opened();
  const files = titles.files();
  expect([...titles.titles()]).toEqual([[README, "陽台種菜"]]);
  store.change(other.id, { title: "買好土" });
  store.change(garden.id, { status: "done" });
  listing.written(README, 1, { token: "x" });
  expect(titles.files()).toBe(files);
  expect(told).not.toHaveBeenCalled();
});

test("a title changed is told once, at once, and so is an unlinking; nothing more once stopped", async () => {
  const { garden, store, titles, told, stop } = await opened();
  store.change(garden.id, { title: "種香草" });
  expect(told).toHaveBeenCalledTimes(1);
  expect(titles.titles().get(README)).toBe("種香草");
  store.change(garden.id, { folder: null });
  expect(told).toHaveBeenCalledTimes(2);
  expect(titles.titles().size).toBe(0);
  stop();
  store.change(garden.id, { folder: notePath("專案/陽台種菜") });
  expect(told).toHaveBeenCalledTimes(2);
});

test("what a folder shows of its task stays the same while anything else changes, and is written", async () => {
  const { garden, other, listing, store } = await opened();
  const linked = createLinkedTasks({ store, listing });
  const of = linked.of();
  const folder = notePath("專案/陽台種菜");
  expect(of(folder)).toEqual({
    id: garden.id,
    title: "陽台種菜",
    status: "open",
    mainNote: README,
  });
  expect(of(notePath("專案"))).toBeUndefined();
  store.change(other.id, { status: "done" });
  store.change(garden.id, { day: null, description: "先量長寬" });
  await store.flush();
  await listing.list();
  expect(linked.of()).toBe(of);
  store.change(garden.id, { status: "done" });
  expect(linked.of()(folder)).toMatchObject({ status: "done" });
  store.change(garden.id, { folder: null });
  expect(linked.of()(folder)).toBeUndefined();
});
