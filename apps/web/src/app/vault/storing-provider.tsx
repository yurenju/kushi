import { type ReactNode, useState } from "react";
import { useFilesStayOut } from "./dragged-files.ts";
import { createImageStore, ImageStoreContext } from "./image-store.ts";
import { type ImportRun, ImportRunContext } from "./import-progress.ts";
import { useRecorder } from "./recording.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** What stores files from outside in the open vault: the import (匯入) running, and the images put in notes and on canvases (白板). */
export const StoringProvider = (props: {
  readonly importRun: ImportRun;
  readonly children: ReactNode;
}) => {
  const { importRun } = props;
  const vault = useVault();
  const listing = useVaultListing();
  const recorder = useRecorder();
  // Made again with the shell, for each vault.
  const [images] = useState(() => createImageStore({ vault, listing, importRun, recorder }));
  useFilesStayOut();
  return (
    <ImportRunContext value={importRun}>
      <ImageStoreContext value={images}>{props.children}</ImageStoreContext>
    </ImportRunContext>
  );
};
