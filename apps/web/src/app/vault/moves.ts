/**
 * The moves and renames Kushi made in the open vault since it was opened, so
 * that an address from before one, further back in the browser's history,
 * still finds what it named. Moves made outside Kushi are not known. And
 * those under way, for what is renamed to show its new name at once.
 */
import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import {
  folderOf,
  isWithin,
  movedAlong,
  nameOf,
  type NotePath,
} from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";

/** A move or rename under way: what is at `from` is there until it is made. */
export type MoveUnderWay = { readonly from: NotePath; readonly to: NotePath };

export type Moves = {
  /** What is at `from` is being moved to `to`; gives what says it is over, made or not. */
  readonly begin: (from: NotePath, to: NotePath) => () => void;
  /** The moves under way; the same array until one begins or is over. */
  readonly underWay: () => readonly MoveUnderWay[];
  /** Calls `listener` each time `underWay` changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Files or folders were moved, each from a path to another: each listener of `subscribeMade` is told. */
  readonly add: (moves: Iterable<readonly [from: NotePath, to: NotePath]>) => void;
  /** Calls `listener` with each file or folder moved, for what is kept by its path. Returns a function that unsubscribes. */
  readonly subscribeMade: (listener: (from: NotePath, to: NotePath) => void) => () => void;
  /**
   * Where what was at `path` may be now, the likeliest first; none when
   * nothing there was moved. More than one when the path was taken again
   * after a move, and what took it moved too: the last there comes first.
   * Only for a path with nothing at it now.
   */
  readonly placesOf: (path: NotePath) => readonly NotePath[];
  /**
   * Starts following the file at `path`: gives where the moves made from
   * now on took it, that very file and not another that had its path.
   */
  readonly follow: (path: NotePath) => () => NotePath;
  /** Kushi made a new note at `path` under a name of its own (未命名), for the person to name. */
  readonly toBeNamed: (path: NotePath) => void;
  /** Whether what is at `path` is such a note, not named since. */
  readonly isToBeNamed: (path: NotePath) => boolean;
  /**
   * Starts watching what was just moved to `path`, in place of the last
   * watched; gives whether it is still there, as far as the listings since
   * tell: gone from one, what has its path later is something else.
   */
  readonly watch: (path: NotePath) => () => boolean;
  /** The vault was listed, or Kushi changed what it lists; `has` tells whether something is at a path. */
  readonly listed: (has: (path: NotePath) => boolean) => void;
};

/** What is at a path, and whether a listing had it there: one begun before it was made may not. */
type Watched = { readonly path: NotePath; readonly seen: boolean };

export const createMoves = (): Moves => {
  const made: (readonly [from: NotePath, to: NotePath])[] = [];
  let underWay: readonly MoveUnderWay[] = [];
  let unnamed: readonly Watched[] = [];
  let watched: { now: Watched | undefined } | undefined;
  const madeListeners = new Set<(from: NotePath, to: NotePath) => void>();
  const listeners = new Set<() => void>();
  const setUnderWay = (now: readonly MoveUnderWay[]) => {
    underWay = now;
    for (const listener of listeners) listener();
  };
  return {
    begin: (from, to) => {
      const move = { from, to };
      setUnderWay([...underWay, move]);
      return () => {
        if (underWay.includes(move)) setUnderWay(underWay.filter((each) => each !== move));
      };
    },
    underWay: () => underWay,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    add: (moves) => {
      for (const [from, to] of moves) {
        made.push([from, to]);
        unnamed = unnamed.flatMap(({ path }) =>
          path === from && nameOf(from) !== nameOf(to)
            ? []
            : [{ path: movedAlong(path, from, to), seen: false }],
        );
        for (const listener of madeListeners) listener(from, to);
      }
    },
    subscribeMade: (listener) => {
      madeListeners.add(listener);
      return () => madeListeners.delete(listener);
    },
    placesOf: (path) =>
      made
        .flatMap(([from], index) =>
          isWithin(path, from)
            ? [made.slice(index).reduce((at, [was, is]) => movedAlong(at, was, is), path)]
            : [],
        )
        .toReversed(),
    toBeNamed: (path) => {
      unnamed = [...unnamed, { path, seen: false }];
    },
    isToBeNamed: (path) => unnamed.some((each) => each.path === path),
    watch: (path) => {
      const cell: { now: Watched | undefined } = { now: { path, seen: false } };
      watched = cell;
      return () => cell.now !== undefined;
    },
    listed: (has) => {
      const stillThere = (each: Watched): readonly Watched[] => {
        if (has(each.path)) return [each.seen ? each : { ...each, seen: true }];
        return each.seen ? [] : [each];
      };
      unnamed = unnamed.flatMap(stillThere);
      if (watched?.now !== undefined) watched.now = stillThere(watched.now)[0];
    },
    follow: (path) => {
      const since = made.length;
      return () => made.slice(since).reduce((at, [was, is]) => movedAlong(at, was, is), path);
    },
  };
};

/** The root route provides it along with the open vault. */
export const MovesContext = createContext<Moves | undefined>(undefined);

export const useMoves = (): Moves =>
  useContext(MovesContext) ?? panic("useMoves outside an open vault");

/** Whether one of `moves` moves what is at `path`, something in it, or a folder it is in. */
export const isBeingMoved = (moves: readonly MoveUnderWay[], path: NotePath): boolean =>
  moves.some(({ from }) => isWithin(path, from) || isWithin(from, path));

/** The moves under way, kept current. */
export const useMovesUnderWay = (): readonly MoveUnderWay[] => {
  const { subscribe, underWay } = useMoves();
  return useSyncExternalStore(subscribe, underWay);
};

/**
 * What the file or folder at a path is to be shown as: by its new name from
 * the moment it is renamed, its path the old one until that is done. One
 * being moved to another folder is shown where it is.
 */
export const useShownPath = (): ((path: NotePath) => NotePath) => {
  const moves = useMovesUnderWay();
  return useCallback(
    (path) =>
      moves.reduce(
        (at, { from, to }) => (folderOf(from) === folderOf(to) ? movedAlong(at, from, to) : at),
        path,
      ),
    [moves],
  );
};
