// How often a full sync walks a Local Copy's folder. Walking is most of what a
// sync of a big folder takes, and the sync asks for the folder's files four
// times: before it, to compare with the server, for the folders, and after
// it. While it changes nothing there, one walk answers them all.
import type { FileSystemLocalFolder } from "./file-system-local-folder.ts";

/**
 * `folder` for one full sync: listing it gives the last listing again, until
 * something is changed in the folder through it. What another program changes
 * meanwhile is not seen until then: it is left for the next look to find, as
 * the sync tells the looks to expect the folder as it was listed.
 */
export const listedOnce = (folder: FileSystemLocalFolder): FileSystemLocalFolder => {
  let listed: Awaited<ReturnType<FileSystemLocalFolder["list"]>> | undefined;
  /** Has the folder walked anew once `change` is made, or cut short halfway. */
  const changing =
    <Args extends readonly unknown[], T>(change: (...args: Args) => T) =>
    (...args: Args): T => {
      listed = undefined;
      return change(...args);
    };
  return {
    ...folder,
    list: async (giveUp) => {
      if (listed?._tag !== "Ok") listed = await folder.list(giveUp);
      return listed;
    },
    write: changing(folder.write),
    deleteFile: changing(folder.deleteFile),
    rename: changing(folder.rename),
    createFolder: changing(folder.createFolder),
    // One kept, being not empty, is tried again at each sync: that changes nothing.
    deleteFolder: async (path) => {
      const deleted = await folder.deleteFolder(path);
      if (deleted._tag === "Ok") listed = undefined;
      return deleted;
    },
  };
};
