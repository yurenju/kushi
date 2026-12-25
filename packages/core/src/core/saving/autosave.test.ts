import { describe, expect, test } from "vitest";
import { createAutosave } from "./autosave.ts";
import { createManualClock } from "./manual-clock.ts";

/** A write that finishes only when the test says so. */
const heldWrites = () => {
  const finishers: (() => void)[] = [];
  let running = 0;
  let mostAtOnce = 0;
  return {
    write: () =>
      new Promise<boolean>((resolve) => {
        running += 1;
        mostAtOnce = Math.max(mostAtOnce, running);
        finishers.push(() => {
          running -= 1;
          resolve(true);
        });
      }),
    started: () => finishers.length,
    finish: async (index: number) => {
      finishers[index]?.();
      // Let the autosave see the write end.
      await Promise.resolve();
      await Promise.resolve();
    },
    mostAtOnce: () => mostAtOnce,
  };
};

const setUp = () => {
  const clock = createManualClock();
  let writes = 0;
  const autosave = createAutosave({
    clock,
    write: async () => {
      writes += 1;
      return true;
    },
  });
  return { clock, autosave, writes: () => writes };
};

describe("autosave", () => {
  test("writes about one second after the last change, not before", () => {
    const { clock, autosave, writes } = setUp();
    autosave.changed();
    clock.advance(999);
    expect(writes()).toBe(0);
    clock.advance(1);
    expect(writes()).toBe(1);
  });

  test("waits again with each change, then writes once", () => {
    const { clock, autosave, writes } = setUp();
    autosave.changed();
    clock.advance(800);
    autosave.changed();
    clock.advance(800);
    expect(writes()).toBe(0);
    clock.advance(200);
    expect(writes()).toBe(1);
    clock.advance(5000);
    expect(writes()).toBe(1);
  });

  test("writes at once when flushed, and not again when the second is up", async () => {
    const { clock, autosave, writes } = setUp();
    autosave.changed();
    await autosave.flush();
    expect(writes()).toBe(1);
    clock.advance(1000);
    expect(writes()).toBe(1);
  });

  test("writes nothing when nothing changed", async () => {
    const { clock, autosave, writes } = setUp();
    await autosave.flush();
    clock.advance(5000);
    expect(writes()).toBe(0);
  });

  test("writes nothing more once a change is written", async () => {
    const { clock, autosave, writes } = setUp();
    autosave.changed();
    clock.advance(1000);
    await autosave.flush();
    clock.advance(5000);
    expect(writes()).toBe(1);
  });

  test("a change during a write is written after it, never alongside it", async () => {
    const clock = createManualClock();
    const held = heldWrites();
    const autosave = createAutosave({ clock, write: held.write });
    autosave.changed();
    clock.advance(1000);
    expect(held.started()).toBe(1);

    autosave.changed();
    clock.advance(1000);
    const flushed = autosave.flush();
    expect(held.started()).toBe(1);

    await held.finish(0);
    expect(held.started()).toBe(2);
    await held.finish(1);
    await flushed;
    expect(held.mostAtOnce()).toBe(1);
  });

  test("flushing during a write waits for it, and writes nothing more without a change", async () => {
    const clock = createManualClock();
    const held = heldWrites();
    const autosave = createAutosave({ clock, write: held.write });
    autosave.changed();
    clock.advance(1000);
    let done = false;
    const flushed = autosave.flush().then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    await held.finish(0);
    await flushed;
    expect(held.started()).toBe(1);
  });

  test("has changes pending from a change until they are written", async () => {
    const clock = createManualClock();
    const held = heldWrites();
    const autosave = createAutosave({ clock, write: held.write });
    expect(autosave.pending()).toBe(false);
    autosave.changed();
    expect(autosave.pending()).toBe(true);
    clock.advance(1000);
    expect(autosave.pending()).toBe(true);
    await held.finish(0);
    expect(autosave.pending()).toBe(false);
  });

  test("a write that did not go through leaves the changes pending, to write with the next flush", async () => {
    const clock = createManualClock();
    let attempts = 0;
    const autosave = createAutosave({
      clock,
      write: async () => {
        attempts += 1;
        return attempts > 1;
      },
    });
    autosave.changed();
    await autosave.flush();
    expect(autosave.pending()).toBe(true);
    await autosave.flush();
    expect(attempts).toBe(2);
    expect(autosave.pending()).toBe(false);
  });
});

describe("with a pause of its own, as a canvas has", () => {
  const setUpSlow = () => {
    const clock = createManualClock();
    let writes = 0;
    let busy = false;
    const autosave = createAutosave({
      clock,
      write: async () => {
        writes += 1;
        return true;
      },
      pause: 3000,
      longest: 15_000,
      busy: () => busy,
    });
    return {
      clock,
      autosave,
      writes: () => writes,
      isBusy: (now: boolean) => {
        busy = now;
      },
    };
  };

  test("a burst of changes is one write, after the pause", () => {
    const { clock, autosave, writes } = setUpSlow();
    for (let change = 0; change < 5; change += 1) {
      autosave.changed();
      clock.advance(1500);
    }
    expect(writes()).toBe(0);
    clock.advance(1500);
    expect(writes()).toBe(1);
  });

  test("changes that go on and on are written at the latest after the longest wait", async () => {
    const { clock, autosave, writes } = setUpSlow();
    for (let second = 0; second < 40; second += 1) {
      autosave.changed();
      clock.advance(1000);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(writes()).toBe(2);
  });

  test("nothing is written while it is busy, but by a flush", async () => {
    const { clock, autosave, writes, isBusy } = setUpSlow();
    autosave.changed();
    isBusy(true);
    clock.advance(20_000);
    expect(writes()).toBe(0);
    isBusy(false);
    clock.advance(3000);
    expect(writes()).toBe(1);
    await autosave.flush();
    isBusy(true);
    autosave.changed();
    await autosave.flush();
    expect(writes()).toBe(2);
  });
});
