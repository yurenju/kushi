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
  /** Files or folders were moved, each from a path to another. */
  readonly add: (moves: Iterable<readonly [from: NotePath, to: NotePath]>) => void;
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
};

export const createMoves = (): Moves => {
  const made: (readonly [from: NotePath, to: NotePath])[] = [];
  let underWay: readonly MoveUnderWay[] = [];
  let unnamed: readonly NotePath[] = [];
  const listeners = new Set<() => void>();
  const setUnderWay = (now: readonly MoveUnderWay[]) => {
    underWay = now;
    for (const listener of listeners) listener();
  };
  return {
    begin: (from, to) => {
      const move = { from, to };
      setUnderWay([...underWay, move]);
      return () => setUnderWay(underWay.filter((each) => each !== move));
    },
    underWay: () => underWay,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    add: (moves) => {
      for (const [from, to] of moves) {
        made.push([from, to]);
        unnamed = unnamed.flatMap((path) =>
          path === from && nameOf(from) !== nameOf(to) ? [] : [movedAlong(path, from, to)],
        );
      }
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
      unnamed = [...unnamed, path];
    },
    isToBeNamed: (path) => unnamed.includes(path),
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
