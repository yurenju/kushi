import type { Clock } from "./autosave.ts";

/** A clock for tests: time moves only when `advance` is called. */
export type ManualClock = Clock & {
  /** Moves time forward by `ms`, running every timer that comes due, in order. */
  readonly advance: (ms: number) => void;
};

export const createManualClock = (): ManualClock => {
  let now = 0;
  let nextId = 0;
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();

  return {
    after: (ms, run) => {
      const id = nextId;
      nextId += 1;
      timers.set(id, { at: now + ms, run });
      return () => timers.delete(id);
    },
    advance: (ms) => {
      const until = now + ms;
      for (;;) {
        const due = [...timers]
          .filter(([, timer]) => timer.at <= until)
          .toSorted(([a, x], [b, y]) => x.at - y.at || a - b)[0];
        if (due === undefined) break;
        const [id, timer] = due;
        timers.delete(id);
        now = timer.at;
        timer.run();
      }
      now = until;
    },
  };
};
