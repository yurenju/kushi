// What a sync does when both sides changed a note, one of them only to follow
// its tasks (#503): both changes stay, with no conflict copy (衝突副本).
import { describe, expect, test } from "vitest";
import {
  fullSync,
  onServer,
  syncedWorld,
  type World,
  writeHere,
  writeThere,
} from "./single-file-testing.ts";
import {
  edited,
  editHere,
  editThere,
  TASKS,
  tasksHere,
  type TasksEdit,
} from "./tasks-file-testing.ts";

const NOTE = "旅行.md";
const hotel = edited(undefined, {
  task: "t-1",
  changeId: "made",
  set: { title: "訂旅館" },
  minute: 0,
});
const done: TasksEdit = { task: "t-1", changeId: "done", set: { status: "done" }, minute: 10 };
const renamed: TasksEdit = {
  task: "t-1",
  changeId: "renamed",
  set: { title: "訂飯店" },
  minute: 20,
};
const START = "# 旅行\n- [ ] 訂旅館 ^t-1\n";

/** The note on both sides after a sync, and every file there is besides the tasks. */
const synced = async (world: World) => {
  const next = await fullSync(world);
  const { ".kushi": _, [TASKS]: tasks, ...there } = await onServer(next.remote);
  const { [TASKS]: here, ...files } = next.local.files();
  expect(there).toEqual(files);
  expect([tasks, here]).toEqual([await tasksHere(next.local), tasks]);
  return files;
};

/** A synced folder and vault, then a note written on each side, with an edit of its task. */
const bothChanged = async (
  here: readonly [string, TasksEdit?],
  there: readonly [string, TasksEdit?],
): Promise<World> => {
  const world = await syncedWorld({ [TASKS]: hotel, [NOTE]: START });
  await writeHere(world.local, NOTE, here[0]);
  if (here[1] !== undefined) await editHere(world.local, here[1]);
  await writeThere(world.remote, NOTE, there[0]);
  if (there[1] !== undefined) await editThere(world.remote.asDevice("手機"), there[1]);
  return world;
};

test("a line unchecked by another program stays so, the note written in there meanwhile", async () => {
  const checked = START.replace("[ ]", "[x]");
  const world = await syncedWorld({ [TASKS]: edited(hotel, done), [NOTE]: checked });
  await writeHere(world.local, NOTE, START);
  await writeThere(world.remote, NOTE, `${checked}乙\n`);
  expect(await synced(world)).toEqual({ [NOTE]: `${START}乙\n` });
});

// The server keeps one version of what a device writes within minutes: what both had is not there.
test.each<[string, string, TasksEdit, string]>([
  ["renamed there", "# 旅行\n- [ ] 訂飯店 ^t-1\n", renamed, "# 旅行\n- [x] 訂飯店 ^t-1\n"],
  [
    "followed there, and written in",
    "# 旅行\n- [x] 訂旅館 ^t-1\n乙\n",
    done,
    "# 旅行\n- [x] 訂旅館 ^t-1\n乙\n",
  ],
])("checked here, %s by who wrote it just before", async (_, there, edit, both) => {
  const start = await syncedWorld({ [TASKS]: hotel, [NOTE]: "# 旅行\n" });
  await writeThere(start.remote, NOTE, START);
  const world = await fullSync(start);
  await writeHere(world.local, NOTE, START.replace("[ ]", "[x]"));
  await editHere(world.local, done);
  await writeThere(world.remote, NOTE, there);
  await editThere(world.remote.asDevice("手機"), edit);
  expect(await synced(world)).toEqual({ [NOTE]: both });
});

describe("a note changed on both sides", () => {
  test.each<[string, readonly [string, TasksEdit?], readonly [string, TasksEdit?], string]>([
    [
      "its line checked here, given another title there",
      ["# 旅行\n- [x] 訂旅館 ^t-1\n", done],
      ["# 旅行\n- [ ] 訂飯店 ^t-1\n", renamed],
      "# 旅行\n- [x] 訂飯店 ^t-1\n",
    ],
    [
      "checked here, written in there",
      ["# 旅行\n- [x] 訂旅館 ^t-1\n", done],
      ["# 東京旅行\n- [ ] 訂旅館 ^t-1\n"],
      "# 東京旅行\n- [x] 訂旅館 ^t-1\n",
    ],
    [
      "written in here, given another title there",
      ["# 旅行\n- [ ] 訂旅館 ^t-1\n- 買票\n"],
      ["# 旅行\n- [ ] 訂飯店 ^t-1\n", renamed],
      "# 旅行\n- [ ] 訂飯店 ^t-1\n- 買票\n",
    ],
    [
      "with a line checked that its task knows nothing of, written in there",
      ["# 旅行\n- [x] 訂旅館 ^t-1\n"],
      [`${START}乙\n`],
      "# 旅行\n- [x] 訂旅館 ^t-1\n乙\n",
    ],
    [
      "followed by both, written in there",
      ["# 旅行\n- [x] 訂旅館 ^t-1\n", done],
      ["# 旅行\n- [x] 訂旅館 ^t-1\n乙\n", done],
      "# 旅行\n- [x] 訂旅館 ^t-1\n乙\n",
    ],
    [
      "its line taken out here, followed there",
      ["# 旅行\n"],
      ["# 旅行\n- [x] 訂旅館 ^t-1\n", done],
      "# 旅行\n",
    ],
  ])("%s, has both", async (_, here, there, both) => {
    expect(await synced(await bothChanged(here, there))).toEqual({ [NOTE]: both });
  });

  test.each<[string, string, string]>([
    ["written in on both", `${START}甲\n`, `${START}乙\n`],
    [
      "given a title each that its task knows nothing of",
      START.replace("訂旅館", "訂飯店"),
      START.replace("訂旅館", "訂民宿"),
    ],
  ])("%s, is kept twice", async (_, here, there) => {
    const files = await synced(await bothChanged([here], [there]));
    expect(files).toEqual({ [NOTE]: there, "旅行（Kushi 衝突 12-10 09.05）.md": here });
  });

  test("is kept twice too when the tasks cannot be read", async () => {
    const here = START.replace("[ ]", "[x]");
    const world = await bothChanged([here, done], [`${START}乙\n`]);
    await writeThere(world.remote, TASKS, "壞了");
    const { local } = await fullSync(world);
    expect(local.files()[NOTE]).toBe(`${START}乙\n`);
    expect(Object.values(local.files())).toContain(here);
  });
});

test("a note published (發布) while it was written here gets the properties, and no copy", async () => {
  const world = await syncedWorld({ [NOTE]: "# 旅行\n" });
  await writeHere(world.local, NOTE, "# 旅行\n還在打\n");
  await writeThere(world.remote, NOTE, "---\npublished_to: posts/a/content.md\n---\n\n# 旅行\n");
  const next = await fullSync(world);
  expect(next.local.files()).toEqual({
    [NOTE]: "---\npublished_to: posts/a/content.md\n---\n\n# 旅行\n還在打\n",
  });
  expect(await onServer(next.remote)).toEqual(next.local.files());
});
