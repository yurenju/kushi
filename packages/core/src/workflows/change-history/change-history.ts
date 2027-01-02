// The change history (修改紀錄) of one note at work: its versions as the
// server last listed them, and what changed between two of them.
import { type Difference, differenceOf } from "../../core/differences/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import { decodeUtf8 } from "../../lib/utf8/index.ts";
import type { ContentHash, HistoryVersion, RequestError } from "../../sync/protocol.ts";
import type { ServerHistory } from "../../sync/server-history.ts";
import type { Compared } from "./writing-sessions.ts";

/** Why it cannot be read: the server cannot be reached, or it refused or failed; or the note is not there any more. */
export type HistoryTrouble = "offline" | "failed" | "gone";

export type ChangeHistoryState = {
  /** The note's versions, newest first; undefined until they are read, and once the note is gone. */
  readonly versions: readonly HistoryVersion[] | undefined;
  /** Why there are none to show. */
  readonly trouble: HistoryTrouble | undefined;
};

/** What came of comparing two versions. */
export type Comparison =
  | { readonly _tag: "Compared"; readonly difference: Difference }
  | { readonly _tag: "NotRead"; readonly trouble: HistoryTrouble }
  /** One of them was written over since it was listed: they have been listed again. */
  | { readonly _tag: "Outdated" };

export type ChangeHistory = {
  readonly state: () => ChangeHistoryState;
  /** Calls `listener` each time the state changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Reads the versions, or reads them again: where that fails, those read before stay, unless the note is gone. */
  readonly refresh: () => Promise<void>;
  /** What changed between two versions. What was read of them once is not asked for again. */
  readonly compare: (compared: Compared) => Promise<Comparison>;
};

/** How many versions are read at a time: a list full of them is soon done, the server not flooded. */
const AT_A_TIME = 6;

export const troubleOf = (
  error: RequestError | { readonly _tag: "FileNotFound" },
): HistoryTrouble =>
  error._tag === "FileNotFound"
    ? "gone"
    : error._tag === "ServerUnreachable"
      ? "offline"
      : "failed";

/** Runs what it is given, no more than `limit` at a time, the rest in turn. */
const atMost = (limit: number) => {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next === undefined) running -= 1;
      // It takes the place of this one.
      else next();
    }
  };
};

type Text =
  | { readonly _tag: "Text"; readonly text: string }
  | Exclude<Comparison, { readonly _tag: "Compared" }>;

/** What was there before the first version. */
const NOTHING: Text = { _tag: "Text", text: "" };

export const createChangeHistory = (
  server: ServerHistory,
  path: NotePath,
  /** Waited for before each comparing, which takes a while for a long note: lets the page have its turn. */
  takeTurns: () => Promise<unknown> = async () => undefined,
): ChangeHistory => {
  let state: ChangeHistoryState = { versions: undefined, trouble: undefined };
  const listeners = new Set<() => void>();
  const change = (next: ChangeHistoryState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  /** The reading going on, and whether another is asked for after it. */
  let reading: Promise<void> | undefined;
  let again = false;
  const readList = async () => {
    const listed = await server.list(path);
    if (listed._tag === "Ok") {
      change({ versions: listed.value, trouble: undefined });
      return;
    }
    const trouble = troubleOf(listed.error);
    if (state.versions === undefined || trouble === "gone")
      change({ versions: undefined, trouble });
  };
  const refresh = (): Promise<void> => {
    if (reading !== undefined) {
      again = true;
      return reading;
    }
    reading = (async () => {
      try {
        do {
          again = false;
          await readList();
        } while (again);
      } finally {
        reading = undefined;
      }
    })();
    return reading;
  };

  /** What was in the versions read, by hash: that never changes, whatever a version is written over with. */
  const texts = new Map<ContentHash, string>();
  /** The same, of those being read now. */
  const asked = new Map<ContentHash, Promise<Text>>();
  const inTurn = atMost(AT_A_TIME);
  /** What changed between two contents, by their hashes: that never changes either. */
  const differences = new Map<string, Promise<Difference>>();
  /** One at a time, each after the page had its turn: a list full of long notes is not to hold it up. */
  const oneByOne = atMost(1);
  const between = (key: string, before: string, now: string): Promise<Difference> => {
    const known = differences.get(key);
    if (known !== undefined) return known;
    const difference = oneByOne(async () => {
      await takeTurns();
      return differenceOf(before, now);
    });
    differences.set(key, difference);
    return difference;
  };
  const readVersion = async ({ id, hash }: HistoryVersion): Promise<Text> => {
    const read = await inTurn(() => server.read(path, id));
    if (read._tag === "Err") {
      const trouble = troubleOf(read.error);
      if (trouble !== "gone") return { _tag: "NotRead", trouble };
      // That version is not there any more: whether the note is, the list tells.
      await refresh();
      return { _tag: "Outdated" };
    }
    const text = decodeUtf8(read.value.content);
    if (text._tag === "Err") return { _tag: "NotRead", trouble: "failed" };
    texts.set(read.value.hash, text.value);
    if (read.value.hash === hash) return { _tag: "Text", text: text.value };
    await refresh();
    return { _tag: "Outdated" };
  };
  const textOf = (version: HistoryVersion): Promise<Text> => {
    const { hash } = version;
    const text = texts.get(hash);
    if (text !== undefined) return Promise.resolve({ _tag: "Text", text });
    const going = asked.get(hash);
    if (going !== undefined) return going;
    const read = readVersion(version).finally(() => asked.delete(hash));
    asked.set(hash, read);
    return read;
  };

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh,
    compare: async ({ from, to }) => {
      const [before, now] = await Promise.all([
        from === undefined ? NOTHING : textOf(from),
        textOf(to),
      ]);
      if (before._tag !== "Text") return before;
      if (now._tag !== "Text") return now;
      const difference = await between(`${from?.hash} ${to.hash}`, before.text, now.text);
      return { _tag: "Compared", difference };
    },
  };
};
