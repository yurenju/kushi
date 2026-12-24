import type { ReactNode } from "react";
import type { UnsyncedFile } from "@kushi/core/sync/index.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { reasonLabel } from "../shell/sync-state.ts";
import { useRemoteStatus } from "./remote-status.ts";
import { useVault } from "./vault-context.ts";

/** What the page says in the file's place when it cannot be opened: the page's heading, and more below it. */
export const NoNote = (props: { readonly children: string; readonly more?: ReactNode }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="main-hint">
      <h1 ref={heading}>{props.children}</h1>
      {props.more !== undefined && <p>{props.more}</p>}
    </div>
  );
};

/**
 * A file the sync to the folder on this computer left out for being too
 * large, opened: it is only in that folder, and other devices do not see it.
 */
const OnlyOnThisComputer = (props: { readonly file: UnsyncedFile; readonly folder: string }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="main-hint main-hint-file">
      <h1 ref={heading} className="main-hint-name">
        {props.file.path.split("/").at(-1)}
      </h1>
      <p>
        {reasonLabel(props.file.reason)}，沒有同步到伺服器。
        <br />
        只在這台電腦上的「{props.folder}」目錄裡，別的裝置看不到。
      </p>
    </div>
  );
};

/** No file is at `path`, as the address writes it: says so (`children`), or why it is on this computer only. */
export const NotThere = (props: { readonly path: string; readonly children: string }) => {
  const remote = useRemoteStatus(useVault());
  const tooLarge = remote?.unsynced?.find(
    (file) => file.path === props.path && file.reason._tag === "TooLarge",
  );
  return tooLarge !== undefined && remote?.localFolder !== undefined ? (
    <OnlyOnThisComputer file={tooLarge} folder={remote.localFolder} />
  ) : (
    <NoNote>{props.children}</NoNote>
  );
};
