// What a sync does when both sides changed the settings file
// (`.kushi/settings.json`): both get the whole of the one changed later.
import { describe, expect, test } from "vitest";
import { settingsPath } from "../core/settings/index.ts";
import {
  fullSync,
  onServer,
  syncedWorld,
  writeHere,
  writeThere,
  type World,
} from "./single-file-testing.ts";

/** A settings file changed at `hour`, with a field this version does not know. */
const settings = (folder: string, hour: number): string =>
  JSON.stringify({
    version: 1,
    changedAt: new Date(Date.UTC(2026, 11, 23, hour)).toISOString(),
    dailyNotes: { folder, template: `${folder}.md` },
  });

/** The files on either side, after a full sync of `world`; those on the server without the folder. */
const synced = async (world: World) => {
  const { local, remote } = await fullSync(world);
  const { ".kushi": _, ...there } = await onServer(remote);
  return { here: local.files(), there };
};

const START = settings("日記", 8);
const [EARLIER, LATER] = [settings("日誌", 9), settings("專案", 10)];
const SAME_TIME = settings("手帳", 10);

describe("the settings file changed on both sides", () => {
  test.each([
    ["later here", START, LATER, EARLIER, LATER],
    ["later there", START, EARLIER, LATER, LATER],
    ["made on both", undefined, EARLIER, LATER, LATER],
  ])("%s, is the later one on both, with no conflict copy", async (_, start, here, there, both) => {
    const world = await syncedWorld(start === undefined ? {} : { [settingsPath]: start });
    await writeHere(world.local, settingsPath, here);
    await writeThere(world.remote, settingsPath, there);
    const files = { [settingsPath]: both };
    expect(await synced(world)).toEqual({ here: files, there: files });
  });

  test("at the same time, is the same one whichever side each was on", async () => {
    const results = [];
    for (const [here, there] of [
      [LATER, SAME_TIME],
      [SAME_TIME, LATER],
    ] as const) {
      const world = await syncedWorld({ [settingsPath]: START });
      await writeHere(world.local, settingsPath, here);
      await writeThere(world.remote, settingsPath, there);
      const files = await synced(world);
      expect(files.there).toEqual(files.here);
      expect(Object.keys(files.here)).toEqual([settingsPath]);
      results.push(files.here[settingsPath]);
    }
    expect([LATER, SAME_TIME]).toContain(results[0]);
    expect(results[1]).toBe(results[0]);
  });

  test.each([
    ["not readable here", "{ 壞了", LATER],
    ["not readable there", LATER, "{ 壞了"],
    ["of a newer version here", '{"version":2}', LATER],
    ["of a newer version there", LATER, '{"version":2}'],
  ])(
    "%s, stays on the server as it is, the one here in a conflict copy",
    async (_, here, there) => {
      const world = await syncedWorld({ [settingsPath]: START });
      await writeHere(world.local, settingsPath, here);
      await writeThere(world.remote, settingsPath, there);
      const files = {
        [settingsPath]: there,
        ".kushi/settings（Kushi 衝突 12-10 09.05）.json": here,
      };
      expect(await synced(world)).toEqual({ here: files, there: files });
    },
  );
});
