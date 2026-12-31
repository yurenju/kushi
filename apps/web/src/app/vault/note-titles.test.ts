// What is searched by name is made again only when a listing or a title
// changes, not with every change of the tasks or every note saved.
import { expect, test, vi } from "vitest";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { createAutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createNotices } from "../notice/notices.ts";
import { createVaultListing } from "./vault-listing.ts";
import { createLinkedTasks } from "../tasks/linked-tasks.ts";
import { createNoteTitles } from "./note-titles.ts";
import { createTaskStore } from "../tasks/task-store.ts";
import { storedTask, tasksFileText, vaultOf } from "../tasks/testing.ts";

const README = notePath("專案/陽台種菜/README.md");

const CONTENT = notePath("專案/十月號投稿/content.md");
const DAY = notePath("日記/2026-12-23.md");
const PLAIN = notePath("看海.md");

const shownSettings = {
  dailyNotesFolder: notePath("日記"),
  subfolders: "none",
  off: undefined,
} as const;

/** Settings read, which have the daily notes in 日記. */
const settings: Parameters<typeof createNoteTitles>[0]["settings"] = {
  getSnapshot: () => shownSettings,
  subscribe: () => () => undefined,
  read: async () => undefined,
};

const opened = async () => {
  const garden = storedTask("陽台種菜", { folder: "專案/陽台種菜" });
  const other = storedTask("買土");
  const vault = vaultOf({
    [README]: "",
    [CONTENT]: "",
    [DAY]: "",
    [PLAIN]: "",
    [taskStorePath]: tasksFileText([garden, other]),
  });
  const clock = createManualClock(new Date(2026, 11, 23, 9, 0));
  const listing = createVaultListing(vault);
  const store = createTaskStore({
    vault,
    clock,
    autosaves: createAutosaveGroup(),
    notices: createNotices(clock),
  });
  /** The title of each note open, and who is told of one typed. */
  const open = new Map<NotePath, string | undefined>();
  let onTyped = () => {};
  const openNotes = {
    get: (path: NotePath) => (open.has(path) ? { title: () => open.get(path) } : undefined),
    openPaths: () => [...open.keys()],
    unwrittenText: () => undefined,
    subscribe: (listener: () => void) => {
      onTyped = listener;
      return () => {};
    },
  };
  const titles = createNoteTitles({ store, listing, openNotes, settings });
  const toldFiles = vi.fn<() => void>();
  titles.subscribeFiles(toldFiles);
  const told = vi.fn<() => void>();
  const stop = titles.subscribe(told);
  await Promise.all([listing.list(), store.read()]);
  told.mockClear();
  toldFiles.mockClear();
  return {
    vault,
    garden,
    other,
    listing,
    store,
    titles,
    open,
    typed: () => onTyped(),
    told,
    toldFiles,
    stop,
  };
};

test("the files stay the same while other tasks change, this one's status does, and a note is saved", async () => {
  const { garden, other, listing, store, titles, told } = await opened();
  const files = titles.files();
  expect(titles.now().of(README)).toBe("陽台種菜");
  expect(titles.now().own(README)).toBeUndefined();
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
  expect(titles.now().of(README)).toBe("種香草");
  store.change(garden.id, { folder: null });
  expect(told).toHaveBeenCalledTimes(2);
  expect(titles.now().of(README)).toBeUndefined();
  stop();
  store.change(garden.id, { folder: notePath("專案/陽台種菜") });
  expect(told).toHaveBeenCalledTimes(2);
});

/** What a note with the property `title` says. */
const titled = (title: string) => `---\ntitle: ${title}\n---\n內文`;

test("a note is called by its title once it was read, and found by it and by its file name", async () => {
  const { titles, told, toldFiles } = await opened();
  expect(titles.now().of(CONTENT)).toBeUndefined();
  titles.noteRead(CONTENT, titled("一年的陽台"));
  expect(titles.now().of(CONTENT)).toBe("一年的陽台");
  expect(titles.now().own(CONTENT)).toBe("一年的陽台");
  const names = titles
    .files()
    ?.targets.find(({ path }) => path === CONTENT)
    ?.names.map(({ text }) => text);
  expect(names).toEqual(["一年的陽台", "content"]);
  expect(told).toHaveBeenCalledTimes(1);
  // Editors only go by what files there are.
  expect(toldFiles).not.toHaveBeenCalled();
  titles.noteRead(CONTENT, "內文");
  expect(titles.now().of(CONTENT)).toBeUndefined();
});

test("a note read that has no title tells no one", async () => {
  const { titles, told } = await opened();
  const files = titles.files();
  titles.noteRead(PLAIN, "內文");
  expect(told).not.toHaveBeenCalled();
  expect(titles.files()).toBe(files);
});

test("a main note keeps its task's title, and a daily note its day, whatever they say", async () => {
  const { titles } = await opened();
  titles.noteRead(README, titled("菜園"));
  titles.noteRead(DAY, titled("好天氣"));
  expect(titles.now().of(README)).toBe("陽台種菜");
  expect(titles.now().own(README)).toBeUndefined();
  expect(titles.now().of(DAY)).toBeUndefined();
});

test("what is typed in an open note comes before what its file says", async () => {
  const { titles, open, typed } = await opened();
  open.set(CONTENT, "打到一半");
  typed();
  expect(titles.now().of(CONTENT)).toBe("打到一半");
  titles.noteRead(CONTENT, titled("檔案裡的"));
  expect(titles.now().of(CONTENT)).toBe("打到一半");
  open.set(CONTENT, "打完了");
  typed();
  open.delete(CONTENT);
  typed();
  expect(titles.now().of(CONTENT)).toBe("打完了");
});

test("a title goes along with its note when that moves, and is gone with it", async () => {
  const { titles, listing } = await opened();
  titles.noteRead(CONTENT, titled("一年的陽台"));
  const to = notePath("專案/陽台種菜/content.md");
  titles.moved([[notePath("專案/十月號投稿"), notePath("專案/陽台種菜")]]);
  listing.moved(CONTENT, to);
  expect(titles.now().of(to)).toBe("一年的陽台");
  expect(titles.now().of(CONTENT)).toBeUndefined();
  // It is not there any more: the vault never had it moved.
  await listing.list();
  expect(titles.now().of(to)).toBeUndefined();
});

test("a title being given is shown at once, and is put back unless another came meanwhile", async () => {
  const { titles } = await opened();
  titles.noteRead(CONTENT, titled("舊的"));
  const putBack = titles.titling(CONTENT, "新的");
  expect(titles.now().of(CONTENT)).toBe("新的");
  putBack();
  expect(titles.now().of(CONTENT)).toBe("舊的");
  const late = titles.titling(CONTENT, "新的");
  titles.noteRead(CONTENT, titled("別處改的"));
  late();
  expect(titles.now().of(CONTENT)).toBe("別處改的");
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
