import { createContext, type ReactNode, useContext } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { commonMessages } from "../common.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** A button on a notice. */
export type NoticeAction = { readonly label: string; readonly run: () => void };

/**
 * A text that names the note it is about as a link that opens it: the way
 * back to a note closed with changes not yet written. `write` gives the
 * text, `link` around the note's name.
 */
export type LinkedText = {
  readonly open: () => void;
  readonly write: (link: (name: ReactNode) => ReactNode) => ReactNode;
};

/**
 * A notice (Notice in docs/design-system.md). `info` goes by itself after a
 * few seconds (longer with `actions`) and does not show while immersed; `warn` and `danger` stay,
 * immersed or not, until what they report is dealt with, and the code that
 * showed them takes them away.
 */
export type Notice = {
  /** One notice per key: showing a key again replaces the notice. */
  readonly key: string;
  readonly tone: "info" | "warn" | "danger";
  readonly text: string | LinkedText;
  /** Notes the text is about, listed under it, each opening its note. */
  readonly notes?: readonly NoticeAction[];
  /** Plain lines listed under the text, for what cannot be opened (files not in the vault). */
  readonly lines?: readonly string[];
  /** Buttons under the text, in this order. */
  readonly actions?: readonly NoticeAction[];
  /** It tells of something going on, and stays until that is over, `info` or not. */
  readonly stays?: boolean;
};

/** How long an `info` notice stays. */
export const NOTICE_SHOWN_MS = 6000;

/** How long one with `actions` stays: long enough to be read and reached with Tab. */
export const NOTICE_WITH_ACTIONS_SHOWN_MS = 20_000;

/** The notices on screen, in the order they came. */
export type Notices = {
  readonly show: (notice: Notice) => void;
  readonly dismiss: (key: string) => void;
  readonly list: () => readonly Notice[];
  /**
   * While held (immersed), `info` notices are not shown, and the few seconds
   * of one that came meanwhile only start once the hold ends. One with
   * `actions` that was showing already has its time again then, too.
   */
  readonly hold: (held: boolean) => void;
  /** While `inUse`, the mouse on it or the focus in it, a notice does not go by itself; its time starts again after. */
  readonly use: (key: string, inUse: boolean) => void;
  /** Calls `listener` whenever the list changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
};

export const createNotices = (clock: Clock): Notices => {
  let list: readonly Notice[] = [];
  const timers = new Map<string, () => void>();
  const listeners = new Set<() => void>();
  const used = new Set<string>();
  let held = false;
  const set = (next: readonly Notice[]) => {
    list = next;
    for (const listener of listeners) listener();
  };
  const stopTimer = (key: string) => {
    timers.get(key)?.();
    timers.delete(key);
  };
  const dismiss = (key: string) => {
    stopTimer(key);
    used.delete(key);
    if (list.some((notice) => notice.key === key)) {
      set(list.filter((notice) => notice.key !== key));
    }
  };
  /** Starts the few seconds of every `info` notice not yet counting down. */
  const startTimers = () => {
    for (const { key, tone, actions, stays } of list) {
      if (tone === "info" && stays !== true && !timers.has(key) && !used.has(key)) {
        timers.set(
          key,
          clock.after(actions === undefined ? NOTICE_SHOWN_MS : NOTICE_WITH_ACTIONS_SHOWN_MS, () =>
            dismiss(key),
          ),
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
      if (!held) {
        startTimers();
        return;
      }
      // Hidden now, and so in use no more.
      used.clear();
      for (const { key, actions } of list) if (actions !== undefined) stopTimer(key);
    },
    use: (key, inUse) => {
      if (inUse) {
        used.add(key);
        stopTimer(key);
      } else if (used.delete(key) && !held) startTimers();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

/** 關閉 on the notice `key`: takes it away. */
export const closing = (notices: Notices, key: string): NoticeAction => ({
  label: t(commonMessages.close),
  run: () => notices.dismiss(key),
});

/** Shows a `warn` notice saying `text`, which stays until its 關閉 is pressed; `actions` come before that. */
export const showClosableWarning = (
  notices: Notices,
  key: string,
  text: string,
  actions: readonly NoticeAction[] = [],
): void =>
  notices.show({
    key,
    tone: "warn",
    text,
    actions: [...actions, closing(notices, key)],
  });

/** The open vault's notices. The root route provides them along with the vault. */
export const NoticesContext = createContext<Notices | undefined>(undefined);

export const useNotices = (): Notices =>
  useContext(NoticesContext) ?? panic("useNotices outside an open vault");
