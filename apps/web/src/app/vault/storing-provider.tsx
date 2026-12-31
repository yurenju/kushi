import { useRouteContext } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useFilesStayOut } from "./dragged-files.ts";
import { createImageStore, ImageStoreContext } from "./image-store.ts";
import { type ImportRun, ImportRunContext } from "./import-progress.ts";
import { useRecorder } from "./recording.ts";
import { createToWebp, ToWebpContext } from "./to-webp.ts";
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
  const { webpConverter } = useRouteContext({ from: "__root__" });
  const settings = useVaultSettings();
  const [toWebp] = useState(() => createToWebp(webpConverter, settings));
  useFilesStayOut();
  return (
    <ImportRunContext value={importRun}>
      <ImageStoreContext value={images}>
        <ToWebpContext value={toWebp}>{props.children}</ToWebpContext>
      </ImageStoreContext>
    </ImportRunContext>
  );
};
