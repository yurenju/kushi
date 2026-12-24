// What walking a folder on this computer takes, the vault's walk (`listTree`)
// and the sync's (`list`) alike: folders read and files asked about side by
// side, as one at a time is slow with thousands, but never too many at once.

/** Runs a task once a slot is free, and frees it when the task is done or failed. */
export type Slots = <T>(task: () => Promise<T>) => Promise<T>;

/** How many files a walk asks the browser about at the same time. */
export const FILES_AT_ONCE = 32;

/** How many folders a walk of a folder reads at the same time: more are no faster (#430). */
export const FOLDERS_AT_ONCE = 16;

/**
 * `limit` slots, taken in the order asked for. A task must not wait for
 * another that needs one: with all of them waiting, none would be free.
 */
export const slotsOf = (limit: number): Slots => {
  let free = limit;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => void waiting.push(resolve));
    return task().finally(() => {
      // Handed on to the next in line, not freed for one that comes later.
      const next = waiting.shift();
      if (next === undefined) free += 1;
      else next();
    });
  };
};

/** Every file and folder directly in `folder`. */
export const handlesIn = async (
  folder: FileSystemDirectoryHandle,
): Promise<(FileSystemDirectoryHandle | FileSystemFileHandle)[]> => {
  const handles: (FileSystemDirectoryHandle | FileSystemFileHandle)[] = [];
  for await (const handle of folder.values()) handles.push(handle);
  return handles;
};
