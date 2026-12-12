import { expect, test } from "vitest";
import { createAutosave } from "./autosave.ts";
import { createAutosaveGroup } from "./autosave-group.ts";
import { createManualClock } from "./manual-clock.ts";

const note = () => {
  const written: string[] = [];
  let text = "";
  const autosave = createAutosave({
    clock: createManualClock(),
    write: async () => {
      written.push(text);
      return true;
    },
  });
  return {
    autosave,
    type: (next: string) => {
      text = next;
      autosave.changed();
    },
    written,
  };
};

test("flushing the group writes every note it holds at once", async () => {
  const group = createAutosaveGroup();
  const a = note();
  const b = note();
  group.track(a.autosave);
  group.track(b.autosave);
  a.type("甲");
  b.type("乙");
  expect(group.pending()).toBe(true);
  await group.flush();
  expect([a.written, b.written]).toEqual([["甲"], ["乙"]]);
  expect(group.pending()).toBe(false);
});

test("a note no longer tracked is left out", async () => {
  const group = createAutosaveGroup();
  const a = note();
  const untrack = group.track(a.autosave);
  untrack();
  a.type("甲");
  expect(group.pending()).toBe(false);
  await group.flush();
  expect(a.written).toEqual([]);
});
