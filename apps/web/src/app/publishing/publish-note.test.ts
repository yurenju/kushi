import { expect, test } from "vitest";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { areSent } from "./publish-note.ts";

const PHOTO = notePath("圖/照片.png");

/** Waits for a photo to get to the server. */
const waiting = () => {
  const clock = createManualClock();
  const listeners = new Set<() => void>();
  const state = { waits: true, syncing: true };
  const outcome: { sent?: boolean } = {};
  const remote = {
    waits: () => state.waits,
    syncing: () => state.syncing,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  void areSent(remote, [PHOTO], clock).then((sent) => (outcome.sent = sent));
  const become = (next: Partial<typeof state>) => {
    Object.assign(state, next);
    for (const listener of listeners) listener();
  };
  const after = async (seconds: number) => {
    clock.advance(seconds * 1000);
    await Promise.resolve();
    await Promise.resolve();
    return outcome.sent;
  };
  return { become, after };
};

test("a large image has as long as it takes to get to the server", async () => {
  const { become, after } = waiting();
  expect(await after(120)).toBeUndefined();
  become({ waits: false });
  expect(await after(0)).toBe(true);
});

test("one that is not on its way is waited for no longer than a moment", async () => {
  const { become, after } = waiting();
  become({ syncing: false });
  expect(await after(14)).toBeUndefined();
  expect(await after(1)).toBe(false);
});
