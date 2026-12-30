// The app signed in to a Kushi server with a Google Calendar linked, for the
// tests of the events (行程) in a day, a week and a month. All of it made up.
import { expect } from "vitest";
import type { CalendarEvent, EventCalendar } from "@kushi/core/core/events/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { EventsBody } from "@kushi/core/sync/events-http.ts";
import { attachmentDatabaseOf } from "../../adapters/attachment-cache.ts";
import { eventsDatabaseOf } from "../../adapters/events-source.ts";
import { fakeKushiServer, type FakeKushiServer } from "../../adapters/fake-kushi-server.ts";
import { fakeVaultSource } from "../../adapters/fake-vault-source.ts";
import { type SettingStore, withKushiServer } from "../../adapters/kushi-server-source.ts";
import type { VaultSource } from "../../adapters/vault-source.ts";
import { renderApp } from "../testing.tsx";
import { SETTINGS, settings } from "../today-testing.ts";
import { type StoredTask, tasksFileText } from "../tasks/testing.ts";
import { copyMark } from "../vault/file-names.ts";

export const MINE: EventCalendar = { id: "mine", name: "我的行程", color: "#039be5" };
export const CLUB: EventCalendar = { id: "club", name: "讀書會", color: "#f4511e" };

/** The moment it is `time` on `day` of December 2026 where this device is; 32 is January 1. */
const at = (day: number, time: string): number => {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return new Date(2026, 11, day, hour, minute).getTime();
};

/** An event from `start` to `end`, each as `[23, "19:00"]`. */
export const timed = (
  title: string,
  start: readonly [day: number, time: string],
  end: readonly [day: number, time: string],
  more: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id: title,
  calendar: MINE.id,
  title,
  when: { _tag: "Times", start: at(...start), end: at(...end) },
  ...more,
});

/** An event of whole days. */
export const wholeDays = (
  title: string,
  first: string,
  last = first,
  more: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id: title,
  calendar: MINE.id,
  title,
  when: { _tag: "Days", first, last },
  ...more,
});

/** What the server answers with these events, all of them, whatever days are asked for. */
export const linked = (
  events: readonly CalendarEvent[],
  calendars: readonly EventCalendar[] = [MINE, CLUB],
): EventsBody => ({ state: "on", calendars, events, unread: [] });

/** One device over its visits: its settings, and its IndexedDB databases. */
export type Device = { readonly settings: SettingStore; readonly cache: string };

const databases: string[] = [];

export const newDevice = (): Device => {
  const cache = `events-test-${crypto.randomUUID()}`;
  databases.push(cache, attachmentDatabaseOf(cache), eventsDatabaseOf(cache));
  const stored = new Map<string, string>();
  return {
    cache,
    settings: {
      read: (key) => stored.get(key),
      write: (key, value) => {
        if (value === undefined) stored.delete(key);
        else stored.set(key, value);
      },
    },
  };
};

/** Deletes what the devices of a test kept; to be called after each, the apps unmounted. */
export const forgetDevices = () =>
  Promise.all(
    databases.splice(0).map(
      (name) =>
        new Promise((resolve) => {
          indexedDB.deleteDatabase(name).onsuccess = resolve;
        }),
    ),
  );

/** A server with one vault: these tasks, and daily notes in 日記. */
export const serverWith = (
  tasks: readonly StoredTask[] = [],
  files: Readonly<Record<string, string>> = {},
): FakeKushiServer =>
  fakeKushiServer({
    vaults: {
      筆記庫: {
        files: {
          "想法.md": "# 想法\n",
          [SETTINGS]: settings(),
          ".kushi/tasks.json": tasksFileText(tasks),
          ...files,
        },
      },
    },
  });

/** At 09:00 on Wednesday 23 December 2026. */
const NOW = new Date(2026, 11, 23, 9, 0);

/** Opens the app at `path` on `device`, signing it in to `server` when it is not yet. */
export const visit = async (
  server: FakeKushiServer,
  path: string,
  { device = newDevice(), now = NOW }: { readonly device?: Device; readonly now?: Date } = {},
) => {
  const redirects: string[] = [];
  const clock = createManualClock(now);
  const sourceOf = (callback?: string): VaultSource =>
    withKushiServer(fakeVaultSource({}), {
      copyMark,
      appOrigin: "https://app.kushi.test",
      fetch: server.fetch,
      openVault: server.openVault,
      settings: device.settings,
      cache: device.cache,
      redirect: (url) => redirects.push(url),
      now: () => clock.now().getTime(),
      reconnectWait: () => new Promise(() => undefined),
      ...(callback === undefined ? {} : { callback }),
    });
  let callback: string | undefined;
  if (device.settings.read("kushi-server") === undefined) {
    await sourceOf().server?.signIn(server.origin);
    callback = server.approve(redirects[0] ?? panic("not sent to sign in"));
  }
  const source = sourceOf(callback);
  const app = await renderApp(path, source, { clock });
  return { ...app, clock, device, source };
};

/** The rows in `root`, events and tasks, in the order they are in: 「19:00 晚餐」 for an event. */
export const rowsIn = (root: ParentNode | null | undefined): readonly string[] =>
  Array.from(root?.querySelectorAll(".event-row, .task-row") ?? [], (row) =>
    row.matches(".task-row")
      ? (row.querySelector(".task-title")?.textContent ?? "")
      : Array.from(row.querySelectorAll(".event-time, .event-title"), ({ textContent }) =>
          textContent.trim(),
        )
          .filter((text) => text !== "")
          .join(" "),
  );

/** Waits until the app has asked for events `times` times, and has taken in what it was told. */
export const askedFor = async (server: FakeKushiServer, times: number) => {
  await expect.poll(() => server.eventsAsked().length).toBeGreaterThanOrEqual(times);
};
