// What is searched by name is made again only when a listing or a title
// changes, not with every change of the tasks or every note saved.
import { describe, expect, test, vi } from "vitest";
import type { NotePath, VaultEntry } from "@kushi/core/core/vault/index.ts";
import { ok } from "@kushi/core/lib/result/index.ts";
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

/** `said` is what the vault tells of notes' titles as it lists them, null for none; a note left out it knows nothing of. */
const opened = async (said: ReadonlyMap<NotePath, string | null> = new Map()) => {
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
  const withTitles = (entries: readonly VaultEntry[]): VaultEntry[] =>
    entries.map((entry) => {
      if (entry.kind === "folder") return { ...entry, children: withTitles(entry.children) };
      const title = said.get(entry.path);
      return title === undefined ? entry : { ...entry, title };
    });
  /** What to wait for before what is listed is given. */
  let held: Promise<void> | undefined;
  const listing = createVaultListing({
    ...vault,
    listTree: async () => {
      const tree = await vault.listTree();
      const listed = tree._tag === "Ok" ? ok(withTitles(tree.value)) : tree;
      await held;
      return listed;
    },
  });
  const store = createTaskStore({
    vault,
    clock,
    autosaves: createAutosaveGroup(),
    notices: createNotices(clock),
  });
  /** The title of each note open, and who is told of one typed. */
  const open = new Map<NotePath, string | undefined>();
  let onTyped = () => {};
  const unwritten = new Set<NotePath>();
  const openNotes = {
    get: (path: NotePath) => (open.has(path) ? { title: () => open.get(path) } : undefined),
    openPaths: () => [...open.keys()],
    unwrittenText: (path: NotePath) => (unwritten.has(path) ? "" : undefined),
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
    unwritten,
    holdListing: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      held = promise;
      return resolve;
    },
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
  const first = titles.titling(CONTENT, "新的");
  expect(titles.now().of(CONTENT)).toBe("新的");
  first.putBack();
  expect(titles.now().of(CONTENT)).toBe("舊的");
  const late = titles.titling(CONTENT, "新的");
  titles.noteRead(CONTENT, titled("別處改的"));
  late.putBack();
  expect(titles.now().of(CONTENT)).toBe("別處改的");
});

describe("titles the vault tells of as it lists the notes", () => {
  test("a note never read here is called by its title, and found by it", async () => {
    const { titles } = await opened(new Map([[CONTENT, "一年的陽台"]]));
    expect(titles.now().of(CONTENT)).toBe("一年的陽台");
    const names = titles
      .files()
      ?.targets.find(({ path }) => path === CONTENT)
      ?.names.map(({ text }) => text);
    expect(names).toEqual(["一年的陽台", "content"]);
  });

  test("one changed, or removed, on another device is what the next listing says", async () => {
    const said = new Map<NotePath, string | null>([[CONTENT, "舊的"]]);
    const { titles, listing, told } = await opened(said);
    titles.noteRead(CONTENT, titled("舊的"));
    expect(told).not.toHaveBeenCalled();
    said.set(CONTENT, "別台改的");
    await listing.list();
    expect(titles.now().of(CONTENT)).toBe("別台改的");
    said.set(CONTENT, null);
    await listing.list();
    expect(titles.now().of(CONTENT)).toBeUndefined();
  });

  test("a listing that finds the same titles changes nothing", async () => {
    const { titles, listing } = await opened(new Map([[CONTENT, "一年的陽台"]]));
    titles.noteRead(CONTENT, titled("一年的陽台"));
    const before = titles.now();
    await listing.list();
    expect(titles.now()).toBe(before);
  });

  test("a note the vault knows nothing of keeps the title it was read with", async () => {
    const { titles, listing } = await opened(new Map([[PLAIN, null]]));
    titles.noteRead(CONTENT, titled("一年的陽台"));
    await listing.list();
    expect(titles.now().of(CONTENT)).toBe("一年的陽台");
  });

  test("a title typed here stays until it is written, whatever is listed meanwhile", async () => {
    const said = new Map([[CONTENT, "舊的"]]);
    const { titles, listing, open, typed, unwritten } = await opened(said);
    open.set(CONTENT, "打的");
    typed();
    await listing.list();
    expect(titles.now().of(CONTENT)).toBe("打的");
    unwritten.add(CONTENT);
    open.delete(CONTENT);
    typed();
    await listing.list();
    expect(titles.now().of(CONTENT)).toBe("打的");
    // Written, and the vault says so.
    unwritten.delete(CONTENT);
    said.set(CONTENT, "打的，別台又改");
    await listing.list();
    expect(titles.now().of(CONTENT)).toBe("打的，別台又改");
  });

  test("a listing begun before the title was written here does not bring the old one back", async () => {
    const said = new Map([[CONTENT, "舊的"]]);
    const { titles, listing, open, typed, unwritten, holdListing } = await opened(said);
    open.set(CONTENT, "打的");
    typed();
    open.delete(CONTENT);
    unwritten.add(CONTENT);
    typed();
    const give = holdListing();
    const listed = listing.list();
    listing.written(CONTENT, 1, { token: "x" });
    unwritten.delete(CONTENT);
    give();
    await listed;
    expect(titles.now().of(CONTENT)).toBe("打的");
  });

  test("a title being given in a list is not put back by a listing while it is written", async () => {
    const { titles, listing } = await opened(new Map([[CONTENT, "舊的"]]));
    const giving = titles.titling(CONTENT, "新的");
    await listing.list();
    expect(titles.now().of(CONTENT)).toBe("新的");
    giving.putBack();
    expect(titles.now().of(CONTENT)).toBe("舊的");
  });

  test("a title goes along with a note moved", async () => {
    const { titles, listing } = await opened(new Map([[CONTENT, "一年的陽台"]]));
    const to = notePath("專案/陽台種菜/content.md");
    titles.moved([[CONTENT, to]]);
    listing.moved(CONTENT, to);
    expect(titles.now().of(to)).toBe("一年的陽台");
    expect(titles.now().of(CONTENT)).toBeUndefined();
  });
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
