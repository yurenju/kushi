// 日、週、月 on the settings page: the day weeks start on, and what has them so at once, and the next time.
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { openAppOn, vaultOf } from "./tasks/testing.ts";
import { comeBack, runInPalette, textsOf, unmountApps, withHeldReads } from "./testing.tsx";
import { SETTINGS, settings } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => page.viewport(1280, 800));
afterEach(unmountApps);

const WEEK = "/week/2026-12-23";
const FROM_SUNDAY = "12/20 – 12/26";
const FROM_MONDAY = "12/21 – 12/27";

const section = () => page.getByRole("region", { name: "日、週、月" });
const choice = (name: string) => section().getByRole("radio", { name, exact: true });
const ranges = () => textsOf(".week-range");
const stored = (vault: MemoryVault): unknown => JSON.parse(vault.textOf(SETTINGS) ?? "{}");

test("is Sunday until Monday is chosen; written at once, and the rest of the file stays", async () => {
  const file = { calendar: { later: 1 } };
  const { vault } = await openAppOn(
    vaultOf({ [SETTINGS]: settings({ folder: "日記" }, file) }),
    "/settings",
  );
  await expect.element(choice("星期日")).toBeEnabled();
  await expect.element(choice("星期日")).toBeChecked();
  await expect.element(section().getByText("跟著筆記庫，每台裝置都一樣。")).toBeVisible();
  await userEvent.click(choice("星期一"));
  await expect
    .poll(() => stored(vault))
    .toMatchObject({ ...file, dailyNotes: { folder: "日記" }, weekStartsOn: "monday" });
  await expect.element(choice("星期一")).toBeChecked();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(() => stored(vault)).toMatchObject({ weekStartsOn: "sunday" });
});

test("not written, it says so and stays as it was", async () => {
  const { vault } = await openAppOn(vaultOf(), "/settings");
  await expect.element(choice("星期日")).toBeEnabled();
  vault.failWrites(true);
  await userEvent.click(choice("星期一"));
  await expect.element(page.getByText("設定沒有存進去。")).toBeVisible();
  await expect.element(choice("星期日")).toBeChecked();
});

test("a week in another pane has it at once", async () => {
  await openAppOn(vaultOf(), WEEK);
  await expect.poll(ranges).toEqual([FROM_SUNDAY]);
  await runInPalette("向右分割");
  await expect.poll(ranges).toEqual([FROM_SUNDAY, FROM_SUNDAY]);
  await runInPalette("設定");
  await userEvent.click(choice("星期一"));
  await expect.poll(ranges).toEqual([FROM_MONDAY]);
});

test("changed on another device, the week on screen has it", async () => {
  const app = await openWithPhone({ [settingsPath]: settings() }, WEEK, new Date(2026, 11, 23, 9));
  await expect.poll(ranges).toEqual([FROM_SUNDAY]);
  await app.changeThere(settingsPath, () =>
    JSON.stringify({
      version: 1,
      changedAt: "2026-12-23T00:00:00.000Z",
      weekStartsOn: "monday",
    }),
  );
  await expect.poll(ranges).toEqual([FROM_MONDAY]);
});

test("the next time, a week is from Monday before the settings are read, and goes by what they then say", async () => {
  const held = withHeldReads(vaultOf({ [SETTINGS]: settings({}, { weekStartsOn: "monday" }) }));
  await openAppOn(held.vault, WEEK);
  await expect.poll(ranges).toEqual([FROM_MONDAY]);
  unmountApps();
  held.hold();
  await openAppOn(held.vault, WEEK);
  await expect.poll(ranges).toEqual([FROM_MONDAY]);
  held.vault.writeOutside(SETTINGS, settings());
  held.releaseReads();
  await expect.poll(ranges).toEqual([FROM_SUNDAY]);
  // That is what is kept now.
  unmountApps();
  held.hold();
  await openAppOn(held.vault, WEEK);
  await expect.poll(ranges).toEqual([FROM_SUNDAY]);
  held.releaseReads();
});

test.each([
  ["a newer Kushi's", JSON.stringify({ version: 2 })],
  ["not readable", "{ 壞了"],
])("with the file %s, it stays what it last was, and cannot be changed", async (_, text) => {
  const { vault, router } = await openAppOn(
    vaultOf({ [SETTINGS]: settings({}, { weekStartsOn: "monday" }) }),
    "/settings",
  );
  await expect.element(choice("星期一")).toBeChecked();
  vault.writeOutside(SETTINGS, text);
  comeBack();
  await expect.element(choice("星期一")).toBeDisabled();
  await expect.element(choice("星期一")).toBeChecked();
  await router.navigate({ to: "/week/$day", params: { day: "2026-12-23" } });
  await expect.poll(ranges).toEqual([FROM_MONDAY]);
});
