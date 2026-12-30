// The events (行程) of the Google Calendar linked to the account on a Kushi
// server, as this device last read them: kept in the browser, so they show
// at once and offline, and read again when asked to. They belong to the
// account, so every vault on the server has the same (ADR 0026).
import type { Result } from "@kushi/core/lib/result/index.ts";
import type { EventsBody } from "@kushi/core/sync/events-http.ts";
import {
  type DayRange,
  type KeptEvents,
  NO_EVENTS,
  parseKeptEvents,
  storedKeptEvents,
  takeInEvents,
} from "@kushi/core/sync/kept-events.ts";
import { type InDatabase, inDatabase, settled } from "./indexed-db.ts";

export type EventsSource = {
  /** What is kept now; the same object while nothing changed. */
  readonly getSnapshot: () => KeptEvents;
  /** Calls `listener` whenever what is kept changed; returns a function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Reads the events on these days again. What is kept stays as it is when
   * that fails, for now or for good: nothing tells the person.
   */
  readonly read: (days: DayRange) => Promise<void>;
};

const STORE = "events";
const KEPT = "kept";

const eventsIn = (database: string): InDatabase =>
  inDatabase(database, 1, (db) => {
    db.createObjectStore(STORE);
  });

/** The IndexedDB database of the events, beside `cache`, that of the notes. */
export const eventsDatabaseOf = (cache: string): string => `${cache}-events`;

export type EventsSourceOptions = {
  /** The IndexedDB database they are kept in. */
  readonly database: string;
  /** Asks the server for the events on these days. */
  readonly ask: (days: DayRange) => Promise<Result<EventsBody, unknown>>;
  /** The time now, in milliseconds. */
  readonly now: () => number;
  /** While it says no, nothing is kept: what is still under way as the person signs out must not fill it again. */
  readonly keeps: () => boolean;
};

/** The events kept on this device; `clear` deletes them all, and gives whether the browser did. */
export const createEventsSource = (
  options: EventsSourceOptions,
): EventsSource & { readonly clear: () => Promise<boolean> } => {
  const inEvents = eventsIn(options.database);
  const listeners = new Set<() => void>();
  let kept = NO_EVENTS;
  const become = (next: KeptEvents) => {
    if (next === kept) return;
    kept = next;
    for (const listener of listeners) listener();
  };

  let loading: Promise<void> | undefined;
  /** What this device kept, taken in once, before anything else is. */
  const loaded = (): Promise<void> => {
    loading ??= inEvents<unknown>(
      [STORE],
      "readonly",
      (transaction) => settled(transaction.objectStore(STORE).get(KEPT)),
      undefined,
    ).then((raw) => {
      if (raw !== undefined && options.keeps()) become(parseKeptEvents(raw));
    });
    return loading;
  };

  /**
   * Keeps what `take` makes of what is stored, and gives it: another tab may
   * have stored days this one has not read. Undefined when the browser refuses.
   */
  const store = (take: (stored: KeptEvents) => KeptEvents): Promise<KeptEvents | undefined> =>
    inEvents<KeptEvents | undefined>(
      [STORE],
      "readwrite",
      async (transaction) => {
        const events = transaction.objectStore(STORE);
        const next = take(parseKeptEvents(await settled<unknown>(events.get(KEPT))));
        events.put(storedKeptEvents(next), KEPT);
        return next;
      },
      undefined,
    );

  /** Counts the times the server was asked, and which of them was taken in last. */
  let asked = 0;
  let takenIn = 0;
  const readNow = async (days: DayRange, onAnswer: () => void): Promise<void> => {
    await loaded();
    if (!options.keeps()) return;
    asked += 1;
    const turn = asked;
    const body = await options.ask(days);
    onAnswer();
    if (body._tag === "Err" || !options.keeps()) return;
    // Something asked after it answered first: this may tell of what is no longer so.
    if (turn < takenIn) {
      await readNow(days, onAnswer);
      return;
    }
    takenIn = turn;
    const take = (before: KeptEvents) => takeInEvents(before, body.value, days, options.now());
    become(take(kept));
    const stored = await store(take);
    if (stored !== undefined && turn === takenIn && options.keeps()) become(stored);
  };

  // Before a view asks: it is to be there as the tasks are, not to move them after.
  if (options.keeps()) void loaded();

  /** What waits for the server's answer, by its days: panes on the same ones ask once. */
  const reading = new Map<string, Promise<void>>();

  return {
    getSnapshot: () => kept,
    subscribe: (listener) => {
      listeners.add(listener);
      void loaded();
      return () => listeners.delete(listener);
    },
    read: (days) => {
      const key = `${days.first} ${days.last}`;
      const going = reading.get(key);
      if (going !== undefined) return going;
      const read = readNow(days, () => reading.delete(key)).finally(() => {
        if (reading.get(key) === read) reading.delete(key);
      });
      reading.set(key, read);
      return read;
    },
    clear: async () => {
      loading = Promise.resolve();
      become(NO_EVENTS);
      return inEvents(
        [STORE],
        "readwrite",
        async (transaction) => {
          transaction.objectStore(STORE).clear();
          return true;
        },
        false,
      );
    },
  };
};
