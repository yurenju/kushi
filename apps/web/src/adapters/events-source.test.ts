import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CalendarEvent } from "@kushi/core/core/events/index.ts";
import { err, ok, panic, type Result } from "@kushi/core/lib/result/index.ts";
import type { EventsBody } from "@kushi/core/sync/events-http.ts";
import type { DayRange } from "@kushi/core/sync/kept-events.ts";
import { createEventsSource, type EventsSource } from "./events-source.ts";

let database = "";
beforeEach(() => {
  database = `events-source-test-${crypto.randomUUID()}`;
});
afterEach(
  () =>
    new Promise((resolve) => {
      indexedDB.deleteDatabase(database).onsuccess = resolve;
    }),
);

const WEEK: DayRange = { first: "2026-12-20", last: "2026-12-26" };
const NEXT: DayRange = { first: "2026-12-27", last: "2027-01-02" };

const on = (...titles: readonly string[]): EventsBody => ({
  state: "on",
  calendars: [{ id: "me", name: "我", color: "#039be5" }],
  events: titles.map((title): CalendarEvent => ({
    id: title,
    calendar: "me",
    title,
    when: { _tag: "Days", first: "2026-12-23", last: "2026-12-23" },
  })),
  unread: [],
});

type Answer = Result<EventsBody, unknown>;

/** The events on a device whose server answers with `ask`. */
const open = (ask: (days: DayRange) => Promise<Answer>, keeps: () => boolean = () => true) =>
  createEventsSource({ database, ask, now: () => 1000, keeps });
const titles = (source: EventsSource) => source.getSnapshot().events.map(({ title }) => title);
const offline = async (): Promise<Answer> => err("offline");

test("what was read is there on a later visit, with the server out of reach", async () => {
  await open(async () => ok(on("晚餐"))).read(WEEK);
  const later = open(offline);
  const heard = vi.fn<() => void>();
  later.subscribe(heard);
  await expect.poll(() => titles(later)).toEqual(["晚餐"]);
  expect(heard).toHaveBeenCalledOnce();
  await later.read(WEEK);
  expect(titles(later)).toEqual(["晚餐"]);
  // That it could not be read now is no reason to link again.
  expect(later.getSnapshot().ended).toBe(false);
});

test("what was read is taken in before anything shows it", async () => {
  await open(async () => ok(on("晚餐"))).read(WEEK);
  const later = open(offline);
  await expect.poll(() => titles(later)).toEqual(["晚餐"]);
});

test("two tabs keep what the other has read", async () => {
  const answers: EventsBody[] = [];
  const ask = async (): Promise<Answer> => ok(answers.shift() ?? panic("asked too often"));
  const [one, other] = [open(ask), open(ask)];
  answers.push(on());
  await other.read(NEXT);
  answers.push(on("晚餐"));
  await one.read(WEEK);
  answers.push(on());
  await other.read(NEXT);
  expect(titles(other)).toEqual(["晚餐"]);
  answers.push({ state: "reconnect" });
  await other.read(NEXT);
  const later = open(offline);
  await later.read(WEEK);
  expect(titles(later)).toEqual(["晚餐"]);
  expect(later.getSnapshot()).toMatchObject({ ended: true });
  expect(later.getSnapshot().readAt.size).toBe(14);
});

test("the days asked for twice at once are asked for once", async () => {
  const ask = vi.fn<(days: DayRange) => Promise<Answer>>(async () => ok(on("晚餐")));
  const source = open(ask);
  await Promise.all([source.read(WEEK), source.read(WEEK), source.read(NEXT)]);
  expect(ask).toHaveBeenCalledTimes(2);
  await source.read(WEEK);
  expect(ask).toHaveBeenCalledTimes(3);
});

test("an answer older than one taken in is asked for again", async () => {
  const waiting: ((answer: Answer) => void)[] = [];
  const source = open(() => new Promise((resolve) => waiting.push(resolve)));
  const answer = async (index: number, given: Answer) => {
    await expect.poll(() => waiting.length).toBeGreaterThan(index);
    (waiting[index] ?? panic("nothing asked"))(given);
  };
  const [first, second] = [source.read(WEEK), source.read(NEXT)];
  await answer(1, ok({ state: "off" }));
  await second;
  // From before nothing was linked.
  await answer(0, ok(on("晚餐")));
  await answer(2, ok({ state: "off" }));
  await first;
  expect(titles(source)).toEqual([]);
});

test("nothing is asked or kept once signed out, whatever was under way", async () => {
  let signedIn = true;
  let answer: (given: Answer) => void = () => panic("nothing asked");
  const ask = vi.fn<(days: DayRange) => Promise<Answer>>(
    () => new Promise((resolve) => (answer = resolve)),
  );
  const source = open(ask, () => signedIn);
  const read = source.read(WEEK);
  await expect.poll(() => ask.mock.calls.length).toBe(1);
  signedIn = false;
  expect(await source.clear()).toBe(true);
  answer(ok(on("晚餐")));
  await read;
  await source.read(NEXT);
  expect(ask).toHaveBeenCalledOnce();
  expect(titles(source)).toEqual([]);
});

test("cleared, nothing is left on the device", async () => {
  const source = open(async () => ok(on("晚餐")));
  await source.read(WEEK);
  expect(await source.clear()).toBe(true);
  expect(titles(source)).toEqual([]);
  const later = open(offline);
  await later.read(WEEK);
  expect(titles(later)).toEqual([]);
});
