import { createContext, useContext } from "react";
import type { Clock } from "../../core/saving/index.ts";
import { panic } from "../../lib/result/index.ts";

/**
 * A notice (Notice in docs/design-system.md). `info` goes by itself after a
 * few seconds and does not show while immersed; `danger` stays until what
 * it reports is dealt with, and the code that showed it takes it away.
 */
export type Notice = {
  /** One notice per key: showing a key again replaces the notice. */
  readonly key: string;
  readonly tone: "info" | "danger";
  readonly text: string;
  readonly action?: { readonly label: string; readonly run: () => void };
};

/** How long an `info` notice stays. */
export const NOTICE_SHOWN_MS = 6000;

/** The notices on screen, in the order they came. */
export type Notices = {
  readonly show: (notice: Notice) => void;
  readonly dismiss: (key: string) => void;
  readonly list: () => readonly Notice[];
  /**
   * While held (immersed), `info` notices are not shown, and the few seconds
   * of one that came meanwhile only start once the hold ends.
   */
  readonly hold: (held: boolean) => void;
  /** Calls `listener` whenever the list changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
};

export const createNotices = (clock: Clock): Notices => {
  let list: readonly Notice[] = [];
  const timers = new Map<string, () => void>();
  const listeners = new Set<() => void>();
  let held = false;
  const set = (next: readonly Notice[]) => {
    list = next;
    for (const listener of listeners) listener();
  };
  const dismiss = (key: string) => {
    timers.get(key)?.();
    timers.delete(key);
    if (list.some((notice) => notice.key === key)) {
      set(list.filter((notice) => notice.key !== key));
    }
  };
  /** Starts the few seconds of every `info` notice not yet counting down. */
  const startTimers = () => {
    for (const { key, tone } of list) {
      if (tone === "info" && !timers.has(key)) {
        timers.set(
          key,
          clock.after(NOTICE_SHOWN_MS, () => dismiss(key)),
        );
      }
    }
  };
  return {
    show: (notice) => {
      dismiss(notice.key);
      set([...list, notice]);
      if (!held) startTimers();
    },
    dismiss,
    list: () => list,
    hold: (now) => {
      held = now;
      if (!held) startTimers();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

/** The open vault's notices. The root route provides them along with the vault. */
export const NoticesContext = createContext<Notices | undefined>(undefined);

export const useNotices = (): Notices =>
  useContext(NoticesContext) ?? panic("useNotices outside an open vault");
