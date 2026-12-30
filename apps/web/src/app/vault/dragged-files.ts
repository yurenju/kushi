/** Files dragged in from the computer. */
import { useEffect } from "react";

/** Whether files are dragged, not a link or text dragged about. */
export const carriesFiles = (dragged: DataTransfer | null): boolean =>
  dragged?.types.includes("Files") === true;

/** The files of a drop; a folder is one too, which holds nothing to read. */
export const filesDropped = (dropped: DataTransfer | null): readonly File[] =>
  Array.from(dropped?.items ?? []).flatMap((item) => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    if (file === null) return [];
    // Named as an image, it is none.
    return [item.webkitGetAsEntry()?.isDirectory === true ? new File([], "") : file];
  });

/** Keeps files let go of where nothing takes them from being opened in place of the app, which the browser does. */
export const useFilesStayOut = (): void => {
  useEffect(() => {
    const listening = new AbortController();
    for (const type of ["dragover", "drop"] as const) {
      window.addEventListener(
        type,
        (event) => {
          if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "none";
        },
        { signal: listening.signal },
      );
    }
    return () => listening.abort();
  }, []);
};
