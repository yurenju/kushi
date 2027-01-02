import { expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import { err, panic } from "../../lib/result/index.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import { createMemoryServerVault } from "../../sync/memory-server.ts";
import { ServerUnreachable } from "../../sync/protocol.ts";
import type { ServerTrash } from "../../sync/server-trash.ts";
import { createTrashSession, type TrashSession } from "./trash-session.ts";

/** A vault whose files at `paths` were deleted, the first of them first, and the page on it. */
const withDeleted = async (...paths: readonly string[]) => {
  const server = createMemoryServerVault({
    files: Object.fromEntries(paths.map((path) => [path, `在 ${path}`])),
  });
  for (const path of paths) {
    const read = await server.read(notePath(path));
    await server.deleteFile(
      notePath(path),
      read._tag === "Ok" ? read.value.version : panic(`no ${path}`),
    );
  }
  const net = {
    reachable: true,
    /** How many files are still put back before it goes. */
    restoresLeft: Infinity,
    settled: 0,
    asked: 0,
  };
  const cutOff = () => err(new ServerUnreachable("offline"));
  const trash: ServerTrash = {
    list: async () => (net.reachable ? server.trash({ openings: true }) : cutOff()),
    read: async (id) => (net.reachable ? server.readTrashed(id) : cutOff()),
    restore: async (id) => {
      net.asked += 1;
      if (net.restoresLeft === 0) net.reachable = false;
      net.restoresLeft -= 1;
      return net.reachable ? server.restoreTrashed(id, { rename: true }) : cutOff();
    },
    settle: async () => {
      net.settled += 1;
    },
  };
  const session = createTrashSession(trash);
  const close = session.open();
  await session.refresh();
  return { server, session, net, close };
};

const shown = (session: TrashSession) => session.state().files?.map(({ path }) => path);
const files = (session: TrashSession) => session.state().files ?? panic("nothing is read");

test("files are put back where they were, and are off the list", async () => {
  const { server, session, net } = await withDeleted("旅行/第一天.md", "旅行/第二天.md", "a.md");
  expect(shown(session)).toEqual(["a.md", "旅行/第二天.md", "旅行/第一天.md"]);

  const report = await session.restore(files(session).slice(1));

  expect(report.restored.map(({ path }) => path)).toEqual(["旅行/第二天.md", "旅行/第一天.md"]);
  expect(report.left).toEqual([]);
  expect(shown(session)).toEqual(["a.md"]);
  expect(session.state().restoring.size).toBe(0);
  expect(net.settled).toBe(1);
  expect((await server.read(notePath("旅行/第一天.md")))._tag).toBe("Ok");
});

test("of two that had one name, the last deleted has it back, and the other a number", async () => {
  const { server, session } = await withDeleted("a.md");
  const again = await server.create(notePath("a.md"), encodeUtf8("新"));
  await server.deleteFile(notePath("a.md"), again._tag === "Ok" ? again.value.version : "");
  await session.refresh();

  const { restored } = await session.restore(files(session));

  expect(restored.map(({ file, path }) => [file.opening, path])).toEqual([
    ["新", "a.md"],
    ["在 a.md", "a 2.md"],
  ]);
});

test("one that cannot be put back stays, the others come back, each with why", async () => {
  const { server, session } = await withDeleted("資料/a.md", "b.md", "c.md");
  const [c] = files(session);
  // Put back on another device, and a file where a folder was.
  await server.restoreTrashed(c?.id ?? "");
  await server.deleteFolder(notePath("資料"));
  await server.create(notePath("資料"), encodeUtf8(""));

  const report = await session.restore(files(session));

  expect(report.restored.map(({ path }) => path)).toEqual(["b.md"]);
  expect(report.left.map(({ file, why }) => [file.path, why])).toEqual([
    ["c.md", "gone"],
    ["資料/a.md", "folderTaken"],
  ]);
  await session.refresh();
  expect(shown(session)).toEqual(["資料/a.md"]);
});

test("once the server is out of reach no more are tried, and those left stay on the list", async () => {
  const many = Array.from({ length: 20 }, (_, index) => `${index}.md`);
  const { session, net } = await withDeleted(...many);
  net.restoresLeft = 2;

  const report = await session.restore(files(session));

  expect(report.restored).toHaveLength(2);
  expect(report.left).toHaveLength(18);
  expect(new Set(report.left.map(({ why }) => why))).toEqual(new Set(["offline"]));
  expect(net.asked).toBeLessThan(20);
  expect(shown(session)).toEqual(report.left.map(({ file }) => file.path));
});

test("a page that opens offline says so; one that shows the files keeps them", async () => {
  const { session, net, close } = await withDeleted("a.md");
  net.reachable = false;

  await session.refresh();
  expect(shown(session)).toEqual(["a.md"]);
  expect(session.state().trouble).toBeUndefined();

  // Another page opens beside it.
  const closeOther = session.open();
  await session.refresh();
  expect(shown(session)).toEqual(["a.md"]);

  closeOther();
  close();
  session.open();
  await session.refresh();
  expect(session.state()).toMatchObject({ files: undefined, trouble: "offline" });

  net.reachable = true;
  await session.refresh();
  expect(shown(session)).toEqual(["a.md"]);
  expect(session.state().trouble).toBeUndefined();
});

test("a list asked for while files are put back does not show them again", async () => {
  const { session } = await withDeleted("a.md", "b.md");
  const seen: (readonly string[] | undefined)[] = [];
  const restoring = session.restore(files(session));
  session.subscribe(() => seen.push(shown(session)));
  await Promise.all([restoring, session.refresh(), session.refresh()]);
  const gone = seen.findIndex((list) => list?.length === 0);
  expect(seen.slice(gone).every((list) => list?.length === 0)).toBe(true);
});

test("a file being put back is not asked for twice", async () => {
  const { session, net } = await withDeleted("a.md");
  const all = files(session);
  const [first, second] = await Promise.all([session.restore(all), session.restore(all)]);
  expect(net.asked).toBe(1);
  expect(first.restored).toHaveLength(1);
  expect(second).toEqual({ restored: [], left: [] });
});
