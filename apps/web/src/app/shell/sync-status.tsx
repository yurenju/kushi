import {
  createContext,
  type ReactNode,
  type ToggleEvent,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { panic, unreachable } from "@kushi/core/lib/result/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { UnsyncedFile } from "@kushi/core/sync/index.ts";
import type { ReadActivity } from "@kushi/core/sync/protocol.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { latestSummary } from "../activity/activity-view.ts";
import { troubleText } from "../vault/server-sign-in.tsx";
import { useImportProgress } from "../vault/import-progress.ts";
import type { RemoteView } from "../vault/remote-status.ts";
import { BottomSheet } from "./bottom-sheet.tsx";
import {
  agoLabel,
  reasonLabel,
  serverLabel,
  type SyncState,
  syncLabel,
  syncTone,
  troubleLabel,
} from "./sync-state.ts";
import { useShownSyncState } from "./use-shown-sync-state.ts";
import { usePopover } from "./use-popover.ts";
import { useSheetButton } from "./use-sheet-button.ts";
import { sentences } from "../joining.ts";
import { syncStatusMessages } from "./sync-status.messages.ts";
import { importingMessages } from "../vault/importing.messages.ts";
import { entryMenuMessages } from "../vault/entry-menu.messages.ts";
import { t } from "../../lib/i18n/index.ts";

type SyncStatusProps = {
  readonly vaultName: string;
  /** The server the vault syncs with; undefined for a vault on this computer. */
  readonly remote: RemoteView | undefined;
  /** 繼續使用「〈目錄〉」: asks the browser for the folder on the computer again. */
  readonly onAllowFolder?: () => void;
  /** 重新登入: leads to the server's sign-in page. */
  readonly onSignInAgain?: () => void;
  /** Opens the file at `path`, a file that did not sync. */
  readonly onOpenFile?: (path: string) => void;
  /** The vault's activity log, which the details link to; absent where there is none. */
  readonly activity?: ActivityOf;
  /**
   * How a state with nothing wrong shows in the phone layout: only its dot,
   * the words for a screen reader (`dot`), or not at all (`hidden`), but for
   * changes not all sent, whose dot shows on every page. With its words when
   * left out, as anything wrong always is.
   */
  readonly quiet?: "dot" | "hidden";
};

/** The state shown, kept by `ShownSyncProvider`; it has none when there is nothing to say of the vault at all. */
const ShownSyncContext = createContext<{ readonly state: SyncState | undefined } | undefined>(
  undefined,
);

/**
 * Tells how long a sync has gone on for every `SyncStatus` in it: one that
 * goes to another top bar, or comes back, says the same as before.
 */
export const ShownSyncProvider = (
  props: Pick<SyncStatusProps, "remote"> & {
    /** Tells how long a sync has gone on. */
    readonly clock: Clock;
    readonly children: ReactNode;
  },
) => {
  const state = useShownSyncState(props.remote, useImportProgress(), props.clock);
  const shown = useMemo(() => ({ state }), [state]);
  return <ShownSyncContext value={shown}>{props.children}</ShownSyncContext>;
};

/**
 * The top bar's sync status (SyncStatus in docs/design-system.md): a dot
 * and a word left of ⋯, for a vault on a server, while there is something
 * worth knowing: nothing is shown while synced (`ShownSyncProvider`, which
 * has to be around it). A vault
 * on this computer (no `remote`) shows it only while an import runs. Quiet
 * states fade with the top bar; `warn` ones stay while immersed. Clicked, it opens the details,
 * in the phone layout as a Bottom Sheet.
 */
export const SyncStatus = (props: SyncStatusProps) => {
  const detailsId = useId();
  const { open, setOpen, close: closeDetails, popoverRef } = usePopover();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton();
  // Read when the details open, so 上次同步 is current each time.
  const [openedAt, setOpenedAt] = useState(() => new Date());

  const onToggle = (event: ToggleEvent<HTMLDivElement>) => {
    const opened = event.newState === "open";
    if (opened) setOpenedAt(new Date());
    setOpen(opened);
  };

  const { state } = useContext(ShownSyncContext) ?? panic("no ShownSyncProvider around this");
  if (state === undefined) return null;
  const tone = syncTone(state);
  const quiet =
    tone === "warn" ? undefined : state._tag === "Syncing" && props.quiet ? "dot" : props.quiet;
  // Well again while its details are open: they stay until closed.
  if ((state._tag === "Synced" || quiet === "hidden") && !open && !sheetOpen) return null;
  const shown = {
    state,
    vaultName: props.vaultName,
    remote: props.remote,
    now: openedAt,
    onOpenFile: props.onOpenFile,
    ...(props.onAllowFolder === undefined ? {} : { onAllowFolder: props.onAllowFolder }),
    ...(props.onSignInAgain === undefined ? {} : { onSignInAgain: props.onSignInAgain }),
    ...(props.activity === undefined ? {} : { activity: props.activity }),
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="sync-status"
        data-state={state._tag}
        data-tone={tone}
        {...(inSheet
          ? {
              ...sheetButtonProps,
              onClick: () => {
                setOpenedAt(new Date());
                sheetButtonProps.onClick();
              },
            }
          : { "aria-expanded": open, commandfor: detailsId, command: "toggle-popover" })}
      >
        {state._tag === "Importing" || (state._tag === "Downloading" && state.up === true) ? (
          <ImportIcon />
        ) : state._tag === "Downloading" ? (
          <DownloadIcon />
        ) : (
          <span className="sync-status-dot" aria-hidden="true" />
        )}
        <span className={quiet === "dot" ? "visually-hidden" : undefined}>{syncLabel(state)}</span>
      </button>
      {inSheet ? (
        sheetOpen && (
          <BottomSheet {...sheetProps} label={t(syncStatusMessages.label)}>
            {(close) => (
              <div className="sync-details-sheet">
                <DetailsOf {...shown} onClose={close} />
              </div>
            )}
          </BottomSheet>
        )
      ) : (
        <div
          id={detailsId}
          ref={popoverRef}
          className="sync-details"
          popover="auto"
          role="dialog"
          aria-label={t(syncStatusMessages.label)}
          onToggle={onToggle}
        >
          {open && <DetailsOf {...shown} onClose={closeDetails} />}
        </div>
      )}
    </>
  );
};

/** A vault's activity log (活動紀錄), as the details link to it. */
export type ActivityOf = {
  /** Reads a page of the log from the server. */
  readonly read: ReadActivity;
  /** The time now, which tells whether the latest entry was today. */
  readonly now: () => Date;
};

/** What the details say, in the popover and in the Bottom Sheet; `onClose` closes either. */
const DetailsOf = ({
  state,
  remote,
  onOpenFile,
  ...props
}: {
  readonly state: SyncState;
  readonly vaultName: string;
  readonly remote: RemoteView | undefined;
  readonly now: Date;
  readonly activity?: ActivityOf;
  readonly onAllowFolder?: () => void;
  readonly onSignInAgain?: () => void;
  readonly onOpenFile: ((path: string) => void) | undefined;
  readonly onClose: () => void;
}) => {
  if (state._tag === "Importing") return <ImportDetails state={state} />;
  if (remote === undefined) return null;
  return (
    <SyncDetails
      {...props}
      state={state}
      remote={remote}
      onOpenFile={(path) => {
        props.onClose();
        onOpenFile?.(path);
      }}
    />
  );
};

/** What the details say in `state`: a heading, the facts, and a note on what it means. */
const SyncDetails = (props: {
  readonly state: SyncState;
  readonly vaultName: string;
  readonly remote: RemoteView;
  readonly now: Date;
  readonly activity?: ActivityOf;
  readonly onAllowFolder?: () => void;
  readonly onSignInAgain?: () => void;
  readonly onOpenFile: (path: string) => void;
  /** Closes the details. */
  readonly onClose: () => void;
}) => {
  const { state, remote } = props;
  const facts: (readonly [string, string])[] = [];
  if (remote.lastSynced !== undefined) {
    facts.push([t(syncStatusMessages.lastSynced), agoLabel(remote.lastSynced, props.now)]);
  }
  if (remote.localFolder !== undefined) {
    facts.push([
      t(syncStatusMessages.localFolder),
      t(syncStatusMessages.folderName, { folder: remote.localFolder }),
    ]);
  }
  if (remote.server !== undefined)
    facts.push([t(syncStatusMessages.server), serverLabel(remote.server)]);
  return (
    <>
      <p className="sync-details-heading">
        {headingOf(state, props.vaultName, remote.localFolder)}
      </p>
      {state._tag === "Downloading" && <ProgressOf progress={state} />}
      {(state._tag === "Syncing" || state._tag === "Unsynced" || state._tag === "SyncFailed") &&
        state.transfer !== undefined && <ProgressOf progress={state.transfer} sent />}
      {(state._tag === "Unsynced" || state._tag === "SyncFailed") && (
        <UnsyncedFiles
          files={state.files}
          now={props.now}
          retryAt={state._tag === "SyncFailed" ? state.retryAt : undefined}
          onOpen={props.onOpenFile}
        />
      )}
      {noteOf(state, remote.localFolder)}
      {state._tag === "Refused" && state.trouble !== "signedOut" && remote.server !== undefined && (
        <p className="sync-details-note">{troubleText(remote.server, state.trouble)}</p>
      )}
      {state._tag === "Refused" && state.trouble === "signedOut" && (
        <p>
          <button type="button" className="button" onClick={props.onSignInAgain}>
            {t(syncStatusMessages.signInAgain)}
          </button>
        </p>
      )}
      {state._tag === "SyncFailed" && remote.retryNow !== undefined && (
        <p>
          <button type="button" className="button" onClick={remote.retryNow}>
            {t(syncStatusMessages.retryNow)}
          </button>
        </p>
      )}
      {state._tag === "NeedsPermission" && (
        <p>
          <button type="button" className="button" onClick={props.onAllowFolder}>
            {t(syncStatusMessages.allowFolder, { folder: remote.localFolder ?? props.vaultName })}
          </button>
        </p>
      )}
      {facts.length > 0 && (
        <dl className="sync-details-facts">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {remote.localFolder !== undefined &&
        state._tag !== "Downloading" &&
        state._tag !== "NeedsPermission" && (
          <p className="sync-details-aside">{t(syncStatusMessages.onlyWhileOpen)}</p>
        )}
      {props.activity !== undefined && (
        <ActivityLink activity={props.activity} onOpen={props.onClose} />
      )}
    </>
  );
};

/**
 * 活動紀錄, a link to the activity log, and after it the latest entry
 * summed up, read when the details open; nothing after it while it is
 * read, when the log is empty, or when it cannot be read.
 */
const ActivityLink = (props: { readonly activity: ActivityOf; readonly onOpen: () => void }) => {
  const { read, now } = props.activity;
  const [summary, setSummary] = useState<string>();
  useEffect(() => {
    let current = true;
    void read({ limit: 1 }).then((page) => {
      const latest = page._tag === "Ok" ? page.value.entries[0] : undefined;
      if (current && latest !== undefined) setSummary(latestSummary(latest, now()));
    });
    return () => {
      current = false;
    };
  }, [read, now]);
  return (
    <p className="sync-details-activity">
      <PaneLink item={{ kind: "activity" }} className="sync-details-link" onClick={props.onOpen}>
        {t(syncStatusMessages.activity)}
      </PaneLink>
      {summary !== undefined && <span className="sync-details-summary">{summary}</span>}
    </p>
  );
};

/** How many files the details list at most; the rest are counted. */
const MAX_LISTED = 5;

/** The files that did not sync, one a row: the name, which opens it, and why. */
const UnsyncedFiles = (props: {
  readonly files: readonly UnsyncedFile[];
  readonly now: Date;
  readonly retryAt: Date | undefined;
  readonly onOpen: (path: string) => void;
}) => {
  const rest = props.files.length - MAX_LISTED;
  return (
    <>
      <ul className="sync-details-files">
        {props.files.slice(0, MAX_LISTED).map((file) => (
          <li key={file.path}>
            <button
              type="button"
              className="sync-details-file"
              onClick={() => props.onOpen(file.path)}
            >
              {file.path}
            </button>
            <span className="sync-details-reason">
              {reasonLabel(file.reason, { at: props.retryAt, now: props.now })}
            </span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="sync-details-note">{t(syncStatusMessages.more, { count: rest })}</p>
      )}
    </>
  );
};

/** ↓ into the folder on the computer: an arrow down, 14px, 1.5 stroke with round caps. */
const DownloadIcon = () => (
  <svg
    className="sync-status-icon"
    viewBox="0 0 16 16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
  >
    <path
      d="M8 4v8M4.5 8.5 8 12l3.5-3.5"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** ↑ into the vault: an arrow up, 14px, 1.5 stroke with round caps. */
const ImportIcon = () => (
  <svg
    className="sync-status-icon"
    viewBox="0 0 16 16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
  >
    <path
      d="M8 12V4M4.5 7.5 8 4l3.5 3.5"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** A progress bar, and below it how many of the files are done; `sent` or received, where it says so. */
const ProgressOf = (props: {
  readonly progress: { readonly done: number; readonly total: number };
  readonly sent?: boolean;
}) => (
  <>
    <progress
      className="sync-details-progress"
      value={props.progress.done}
      max={props.progress.total}
    />
    <p className="sync-details-count">
      {t(props.sent === true ? syncStatusMessages.filesSent : syncStatusMessages.filesDone, {
        done: props.progress.done,
        count: props.progress.total,
      })}
    </p>
  </>
);

/** An import's details: what is imported, a progress bar, the files done, and how to go on after closing. */
const ImportDetails = (props: { readonly state: Extract<SyncState, { _tag: "Importing" }> }) => {
  const { state } = props;
  return (
    <>
      <p className="sync-details-heading">{headingOf(state, "")}</p>
      <ProgressOf progress={state} />
      {noteOf(state)}
    </>
  );
};

const headingOf = (state: SyncState, vaultName: string, folder?: string): string => {
  switch (state._tag) {
    case "Synced":
      return t(syncStatusMessages.vaultSynced, { vault: vaultName });
    case "Syncing":
      return t(syncStatusMessages.vaultSyncing, { vault: vaultName });
    case "Downloading":
      return state.up === true
        ? t(syncStatusMessages.folderUploading, {
            folder: folder ?? vaultName,
            vault: vaultName,
          })
        : t(syncStatusMessages.vaultDownloading, {
            folder: folder ?? vaultName,
            vault: vaultName,
          });
    case "Importing":
      return state.source.count === 1
        ? t(importingMessages.running, { name: state.source.name })
        : t(importingMessages.runningSeveral, state.source);
    case "Offline":
      return t(syncStatusMessages.isOffline);
    case "Refused":
      return troubleLabel(state.trouble);
    case "NeedsPermission":
      return t(syncStatusMessages.needsPermission);
    case "Unsynced":
      return t(syncStatusMessages.vaultUnsynced, {
        vault: vaultName,
        count: state.files.length,
      });
    case "SyncFailed":
      return t(syncStatusMessages.failed, { count: state.failed });
    default:
      return unreachable(state);
  }
};

/** What the details add below the facts; `localFolder` is the folder on this computer it syncs to. */
const noteOf = (state: SyncState, localFolder?: string): ReactNode => {
  switch (state._tag) {
    case "Synced":
    case "Syncing":
      return null;
    case "Downloading":
      return state.up === true ? (
        <p className="sync-details-aside">{t(syncStatusMessages.uploadPauses)}</p>
      ) : (
        <p className="sync-details-aside">{t(syncStatusMessages.downloadPauses)}</p>
      );
    case "Importing":
      return <p className="sync-details-note">{t(syncStatusMessages.importPauses)}</p>;
    case "Offline":
      return (
        <p className="sync-details-note">
          {sentences(
            state.pending === 0
              ? t(syncStatusMessages.willSync)
              : t(syncStatusMessages.willSend, { count: state.pending }),
            t(entryMenuMessages.offlineSaid),
          )}
        </p>
      );
    case "Refused":
      return (
        <p className="sync-details-note">
          {sentences(
            ...(state.pending === 0
              ? []
              : [t(syncStatusMessages.waitHere, { count: state.pending })]),
            ...(state.trouble === "signedOut" ? [t(syncStatusMessages.signInToSync)] : []),
          )}
        </p>
      );
    case "NeedsPermission":
      return (
        <p className="sync-details-note">
          {t(syncStatusMessages.allowToGoOn, { folder: localFolder ?? "" })}
        </p>
      );
    case "Unsynced":
    case "SyncFailed":
      return (
        <>
          {state.files.some((file) => file.reason._tag === "TooLarge") && (
            <p className="sync-details-note">
              {t(syncStatusMessages.stayHere, { folder: localFolder ?? "" })}
            </p>
          )}
          {state._tag === "SyncFailed" && (
            <p className="sync-details-note">{t(syncStatusMessages.othersGoOn)}</p>
          )}
        </>
      );
    default:
      return unreachable(state);
  }
};
