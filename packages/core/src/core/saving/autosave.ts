/** Where time comes from: real timers in the app, a manual clock in tests. */
export type Clock = {
  /** Runs `run` once `ms` have passed. Returns a function that cancels it. */
  readonly after: (ms: number, run: () => void) => () => void;
  /** The time now; conflict copies are named after it, in local time. */
  readonly now: () => Date;
};

/** How long after the last change autosave writes. */
export const AUTOSAVE_DELAY_MS = 1000;

/**
 * How long after the last change to a canvas (白板) autosave writes, and how
 * long after the first one it does at the latest, however the changes go on.
 * Every save sends the whole file, some hundred kilobytes for a large one,
 * and arranging cards is one change after another, each a second or two after
 * the last: at a note's pace nearly each would be sent. Three seconds make a
 * burst one save, and fifteen are the most that a crash can lose; leaving,
 * hiding the page or switching vaults writes at once anyway.
 */
export const CANVAS_AUTOSAVE = { pause: 3000, longest: 15_000 } as const;

/**
 * When to write one note. It does not decide what to write or whether a
 * write is needed beyond "something changed": `write` does (see `saveNote`).
 */
export type Autosave = {
  /** The text changed: write once no change has come for the pause. */
  readonly changed: () => void;
  /**
   * Writes now any change not yet written, for the moments that cannot
   * wait: switching notes, the page hidden, switching vaults. Resolves once
   * every write has ended, the one in progress included.
   */
  readonly flush: () => Promise<void>;
  /** Resolves once no write runs, at once when none does; it starts none. */
  readonly settled: () => Promise<void>;
  /** Whether a change is not written yet, or being written. */
  readonly pending: () => boolean;
};

/**
 * Schedules the writes of one note. Writes never overlap: a write due while
 * another runs starts when that one ends. With no change, nothing is written.
 * `write` should not reject: it handles its own failures and reports
 * whether the changes went in, so changes that did not stay pending.
 */
export const createAutosave = (options: {
  readonly clock: Clock;
  /** Writes the note; resolves to whether its changes are now in the file. */
  readonly write: () => Promise<boolean>;
  /** How long after the last change it writes, in milliseconds; `AUTOSAVE_DELAY_MS` when not given. */
  readonly pause?: number;
  /** How long after the first change not yet written it writes, however the changes go on. */
  readonly longest?: number;
  /** Whether now is no time to write, as in the middle of a drag: the wait then starts over. A flush does not ask. */
  readonly busy?: () => boolean;
}): Autosave => {
  const {
    clock,
    write,
    pause = AUTOSAVE_DELAY_MS,
    longest = Infinity,
    busy = () => false,
  } = options;
  /** When the first change not yet written came. */
  let since: number | undefined;
  /** A change came since the last write started. */
  let changed = false;
  /** A write came due while another ran. */
  let due = false;
  let writing: Promise<void> | undefined;
  let cancelWait: (() => void) | undefined;

  const startWrite = () => {
    changed = false;
    since = undefined;
    writing = write().then((written) => {
      writing = undefined;
      // Not written (changed outside Kushi, a failed write): still pending, tried again later.
      if (!written) changed = true;
      if (due) {
        due = false;
        if (changed) startWrite();
      }
    });
  };

  /** The wait is over: write now, or right after the write in progress. */
  const writeNow = () => {
    cancelWait?.();
    cancelWait = undefined;
    if (writing !== undefined) due = true;
    else if (changed) startWrite();
  };

  /** Waits for `ms` with no other change; in no time to write, over again. */
  const wait = (ms: number) => {
    cancelWait?.();
    cancelWait = clock.after(ms, () => (busy() ? wait(pause) : writeNow()));
  };

  /** Resolves once no write runs; a write that ends may start the next. */
  const settled = async (): Promise<void> => {
    if (writing === undefined) return;
    await writing;
    await settled();
  };

  return {
    changed: () => {
      changed = true;
      const now = clock.now().getTime();
      since ??= now;
      wait(Math.min(pause, Math.max(0, since + longest - now)));
    },
    flush: async () => {
      writeNow();
      await settled();
    },
    settled,
    pending: () => changed || writing !== undefined,
  };
};
