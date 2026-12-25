import type { ReactNode } from "react";
import type { UnsyncedReason } from "@kushi/core/sync/index.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { useRemoteStatus } from "./remote-status.ts";
import { useVault } from "./vault-context.ts";
import { sizeLabel } from "../size-text.ts";
import { syncStatusMessages } from "../shell/sync-status.messages.ts";
import { t } from "../../lib/i18n/index.ts";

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

type TooLarge = Extract<UnsyncedReason, { _tag: "TooLarge" }>;

/**
 * A file the sync to the folder on this computer left out for being too
 * large, opened: it is only in that folder, and other devices do not see it.
 */
const OnlyOnThisComputer = (props: {
  readonly name: string;
  readonly tooLarge: TooLarge;
  readonly folder: string;
}) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="main-hint main-hint-file">
      <h1 ref={heading} className="main-hint-name">
        {props.name}
      </h1>
      <p>
        {t(syncStatusMessages.fileTooLarge, {
          size: sizeLabel(props.tooLarge.size),
          limit: sizeLabel(props.tooLarge.limit),
        })}
        <br />
        {t(syncStatusMessages.onlyOnThisComputer, { folder: props.folder })}
      </p>
    </div>
  );
};

/** No file is at `path`, as the address writes it: says so (`children`), or why it is on this computer only. */
export const NotThere = (props: { readonly path: string; readonly children: string }) => {
  const remote = useRemoteStatus(useVault());
  const reason = remote?.unsynced?.find((file) => file.path === props.path)?.reason;
  return reason?._tag === "TooLarge" && remote?.localFolder !== undefined ? (
    <OnlyOnThisComputer
      name={props.path.split("/").at(-1) ?? ""}
      tooLarge={reason}
      folder={remote.localFolder}
    />
  ) : (
    <NoNote>{props.children}</NoNote>
  );
};
