import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { OfflineAccess } from "../../adapters/remote-vault.ts";
import type {
  ServerSignIn,
  ServerVaultRow,
  LocalFolder,
  ServerVaults,
  VaultList,
} from "../../adapters/vault-source.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import type { LocalCopyRecord } from "../../adapters/local-copy-memory.ts";
import { type DeletedVault, deletedForGoodAt } from "@kushi/core/sync/server-vaults.ts";
import { CloseIcon, DeleteIcon, OfflineIcon, OpenIcon } from "../menu-icons.tsx";
import { type ActionItem, ItemsMenuButton } from "../shell/menu-button.tsx";
import { MoreIcon } from "../icons.tsx";
import { timeSince } from "../shell/sync-state.ts";
import { OfflineAccessDialog } from "../shell/offline-access-dialog.tsx";
import { CreateServerVault, hostOf, ServerConnect, troubleText } from "./server-sign-in.tsx";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { DeleteVaultDialog } from "./delete-vault-dialog.tsx";
import { deletedVaultsMessages } from "./deleted-vaults.messages.ts";
import { useOnline } from "../shell/use-online.ts";
import { vaultListMessages } from "./vault-list.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * How this device keeps a vault, as its row says it: a folder on this
 * computer is local mode; a vault on a server says its Offline Access.
 */
export type RowAccess =
  | { readonly _tag: "Local" }
  | {
      readonly _tag: "Remote";
      readonly offlineAccess: OfflineAccess;
      /** The folder on this computer it syncs to, and when it last synced. */
      readonly localCopy?: LocalCopyRecord;
    };

const OFFLINE_ACCESS: Readonly<Record<OfflineAccess, Message>> = {
  opened: vaultListMessages.keepsOpened,
  browser: vaultListMessages.keepsAll,
  folder: vaultListMessages.syncsToFolder,
};

/** The folder on this computer a vault syncs to, and how long ago it last did, where that is known. */
const syncsToText = ({ folder, syncedAt }: LocalCopyRecord, now: Date): string =>
  syncedAt === undefined
    ? t(vaultListMessages.syncsTo, { folder })
    : match(timeSince(syncedAt, now), {
        JustNow: () => t(vaultListMessages.syncsToNow, { folder }),
        Minutes: ({ count }) => t(vaultListMessages.syncsToMinutes, { folder, count }),
        Hours: ({ count }) => t(vaultListMessages.syncsToHours, { folder, count }),
        Days: ({ count }) => t(vaultListMessages.syncsToDays, { folder, count }),
      });

/** What a row says on its right, at `now`. */
export const accessText = (access: RowAccess, now = new Date()): string => {
  switch (access._tag) {
    case "Local":
      return t(vaultListMessages.local);
    case "Remote": {
      const copy = access.localCopy;
      if (access.offlineAccess !== "folder" || copy === undefined) {
        return t(OFFLINE_ACCESS[access.offlineAccess]);
      }
      return syncsToText(copy, now);
    }
    default:
      return unreachable(access);
  }
};

type VaultListProps = {
  readonly list: VaultList;
  /** What went wrong opening a vault, said above the buttons. */
  readonly problem?: string | undefined;
  /** Opens the folder `id` of the list. */
  readonly onOpenFolder: (id: string) => void;
  /** Takes the folder off the list, its files staying as they are. */
  readonly onRemoveFolder: (folder: LocalFolder) => Promise<void>;
  /** Asks for a folder on this computer and opens it. */
  readonly onPickFolder: () => void;
  /** The Kushi server, where the app offers it. */
  readonly server?: {
    readonly signIn: ServerSignIn;
    readonly onChoose: (vault: ServerVaultRow) => void;
    /** Creates a vault and opens it; false when the server would not. */
    readonly onCreate: (name: string) => Promise<boolean>;
    readonly onSetOfflineAccess: (vault: ServerVaultRow, access: OfflineAccess) => void;
    /** Deletes a vault, and lists those there are then; false when that failed. */
    readonly onDelete: (vault: ServerVaultRow) => Promise<boolean>;
    /** Restores a deleted vault, and lists those there are then. */
    readonly onRestore: (vault: DeletedVault) => Promise<void>;
    /** Asks the server again, after it could not be used. */
    readonly onRetry: () => void;
  };
};

/** Which form shows under the buttons, the person having asked for it. */
type Form = "connect" | "create" | undefined;

/**
 * What to do with no vault listed yet. A browser that cannot open folders
 * hears of the server; of folders only where there is no server either.
 */
const firstStep = (canOpenFolders: boolean, hasServer: boolean): Message => {
  if (canOpenFolders) return vaultListMessages.pickAFolder;
  return hasServer ? vaultListMessages.signInFirst : vaultListMessages.cannotOpenFolders;
};

/**
 * The vault list (VaultList in docs/design-system.md): the whole screen,
 * before a vault is open or from 切換筆記庫…. The folders on this computer,
 * then the vaults on the Kushi server signed in to, each row saying how
 * this device keeps it; under them, what can be done.
 */
export const VaultListScreen = (props: VaultListProps) => {
  const { list, server } = props;
  const [form, setForm] = useState<Form>(undefined);
  const [settingAccess, setSettingAccess] = useState<ServerVaultRow | undefined>(undefined);
  const [deleting, setDeleting] = useState<ServerVaultRow | undefined>(undefined);
  const screen = useRef<HTMLDivElement>(null);
  /** What has the focus once a row is gone, which had it: the first of these that is there. */
  const focusNext = useRef<readonly string[]>([]);
  /** The vaults listed last, by ID. */
  const listedBefore = useRef<ReadonlySet<string> | undefined>(undefined);
  useEffect(() => {
    if (deleting !== undefined) return;
    const ids = new Set(idsIn(list));
    const before = listedBefore.current;
    listedBefore.current = ids;
    // One back in the list, restored or put back: the button that did it is gone.
    const back = before === undefined ? [] : [...ids].filter((id) => !before.has(id));
    const wanted = [...focusNext.current, ...back.map(rowSelector)];
    focusNext.current = [];
    if (document.activeElement !== document.body) return;
    for (const selector of wanted) {
      const next = screen.current?.querySelector<HTMLElement>(selector);
      if (next !== null && next !== undefined) {
        next.focus();
        return;
      }
    }
  }, [list, deleting]);
  const removeFolder = (folder: LocalFolder) => {
    const at = list.folders.indexOf(folder);
    const beside = [list.folders[at + 1], list.folders[at - 1]].flatMap((each) => each ?? []);
    focusNext.current = [...beside.map(({ id }) => rowSelector(id)), "button"];
    void props.onRemoveFolder(folder);
  };
  const nothingYet = list.folders.length === 0 && list.server === undefined;
  return (
    <div ref={screen} className="vault-list">
      {nothingYet && <p>{t(firstStep(list.canOpenFolders, server !== undefined))}</p>}
      {list.folders.length > 0 && (
        <Group heading={t(vaultListMessages.folders)}>
          <ul className="vault-list-rows">
            {list.folders.map((folder) => (
              <Row
                key={folder.id}
                id={folder.id}
                name={folder.name}
                icon={<FolderIcon />}
                access={{ _tag: "Local" }}
                onOpen={() => props.onOpenFolder(folder.id)}
                more={[
                  [
                    {
                      label: t(deletedVaultsMessages.removeItem),
                      icon: CloseIcon,
                      run: () => removeFolder(folder),
                    },
                  ],
                ]}
              />
            ))}
          </ul>
        </Group>
      )}
      {list.server !== undefined && server !== undefined && (
        <ServerGroup
          vaults={list.server}
          signIn={server.signIn}
          onChoose={server.onChoose}
          onOfflineAccess={setSettingAccess}
          onDelete={setDeleting}
          onRestore={(vault) => void server.onRestore(vault)}
          onRetry={server.onRetry}
        />
      )}
      <div className="vault-list-actions">
        {list.canOpenFolders && (
          <button type="button" className="button" onClick={props.onPickFolder}>
            {t(vaultListMessages.openFolder)}
          </button>
        )}
        {server !== undefined && list.server?._tag === "SignedIn" && (
          <button type="button" className="button" onClick={() => setForm("create")}>
            {t(vaultListMessages.createOnServer)}
          </button>
        )}
        {server !== undefined && list.server === undefined && (
          <button type="button" className="button" onClick={() => setForm("connect")}>
            {t(vaultListMessages.connect)}
          </button>
        )}
      </div>
      {server !== undefined && form === "connect" && list.server === undefined && (
        <ServerConnect server={server.signIn} />
      )}
      {server !== undefined && form === "create" && list.server?._tag === "SignedIn" && (
        <CreateServerVault onCreate={server.onCreate} />
      )}
      {props.problem !== undefined && (
        <p className="vault-list-problem" role="status">
          {props.problem}
        </p>
      )}
      {server !== undefined && settingAccess !== undefined && (
        <OfflineAccessDialog
          vaultName={settingAccess.name}
          current={settingAccess.offlineAccess}
          canSyncToFolder={server.signIn.canSyncToFolder}
          onApply={(access) => server.onSetOfflineAccess(settingAccess, access)}
          onClose={() => setSettingAccess(undefined)}
        />
      )}
      {server !== undefined && deleting !== undefined && (
        <DeleteVaultDialog
          vaultName={deleting.name}
          folder={deleting.localCopy?.folder}
          look={() => server.signIn.contents(deleting)}
          onDelete={async () => {
            const isDeleted = await server.onDelete(deleting);
            if (isDeleted) focusNext.current = [".vault-list-deleted", "button"];
            return isDeleted;
          }}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </div>
  );
};

/** The IDs of the folders and the vaults in `list`, in order. */
const idsIn = ({ folders, server }: VaultList): readonly string[] =>
  [...folders, ...(server?._tag === "SignedIn" ? server.vaults : [])].map(({ id }) => id);

/** The button that opens the vault `id` of the list. */
const rowSelector = (id: string) => `[data-vault="${CSS.escape(id)}"]`;

/** One group of rows under its heading; `aside` sits at the heading's other end. */
const Group = (props: {
  readonly heading: string;
  readonly aside?: string;
  readonly children: ReactNode;
}) => {
  const headingId = useId();
  return (
    <section className="vault-list-group" aria-labelledby={headingId}>
      <h2 className="vault-list-heading">
        <span id={headingId}>{props.heading}</span>
        {props.aside !== undefined && <span>{props.aside}</span>}
      </h2>
      {props.children}
    </section>
  );
};

/** The server signed in to: its vaults, or why it cannot be used and what to do. */
const ServerGroup = (props: {
  readonly vaults: ServerVaults;
  readonly signIn: ServerSignIn;
  readonly onChoose: (vault: ServerVaultRow) => void;
  readonly onOfflineAccess: (vault: ServerVaultRow) => void;
  readonly onDelete: (vault: ServerVaultRow) => void;
  readonly onRestore: (vault: DeletedVault) => void;
  readonly onRetry: () => void;
}) => {
  const { vaults } = props;
  const online = useOnline();
  const host = hostOf(vaults.server);
  switch (vaults._tag) {
    case "SignedIn":
      return (
        <Group heading={host} aside={t(vaultListMessages.signedIn)}>
          {vaults.vaults.length === 0 && (
            <p className="vault-list-note">{t(vaultListMessages.noVaults, { server: host })}</p>
          )}
          <ul className="vault-list-rows">
            {vaults.vaults.map((vault) => (
              <Row
                key={vault.id}
                id={vault.id}
                name={vault.name}
                icon={<CloudIcon />}
                access={{
                  _tag: "Remote",
                  offlineAccess: vault.offlineAccess,
                  ...(vault.localCopy === undefined ? {} : { localCopy: vault.localCopy }),
                }}
                onOpen={() => props.onChoose(vault)}
                more={[
                  [
                    {
                      label: t(vaultListMessages.offlineAccess),
                      icon: OfflineIcon,
                      run: () => props.onOfflineAccess(vault),
                    },
                  ],
                  // One too old to delete vaults does not say which are deleted.
                  vaults.deleted === undefined
                    ? []
                    : [
                        {
                          label: t(deletedVaultsMessages.deleteItem),
                          icon: DeleteIcon,
                          danger: true,
                          ...(online
                            ? { run: () => props.onDelete(vault) }
                            : { off: t(deletedVaultsMessages.deleteOffline) }),
                        },
                      ],
                ]}
              />
            ))}
          </ul>
          {vaults.deleted !== undefined && vaults.deleted.length > 0 && (
            <RecentlyDeleted vaults={vaults.deleted} online={online} onRestore={props.onRestore} />
          )}
        </Group>
      );
    case "Trouble":
      return (
        <Group heading={host}>
          <p className="vault-list-note">{troubleText(vaults.server, vaults.trouble)}</p>
          <div className="vault-list-actions">
            {vaults.trouble === "signedOut" ? (
              <button
                type="button"
                className="button"
                onClick={() => void props.signIn.signIn(vaults.server)}
              >
                {t(vaultListMessages.signIn)}
              </button>
            ) : (
              <button type="button" className="button" onClick={props.onRetry}>
                {t(commonMessages.tryAgain)}
              </button>
            )}
          </div>
        </Group>
      );
    default:
      return unreachable(vaults);
  }
};

/**
 * One vault: a button that opens it, named by the vault, with how this
 * device keeps it as its description. ⋯ at its end has 打開 and what `more`
 * can be done with it, in the phone layout under the vault's name.
 */
const Row = (props: {
  /** Names the row in the list, for the focus. */
  readonly id: string;
  readonly name: string;
  readonly icon: ReactNode;
  readonly access: RowAccess;
  readonly onOpen: () => void;
  readonly more: readonly (readonly ActionItem[])[];
}) => {
  const ids = useId();
  const [first = [], ...others] = props.more;
  return (
    <li className="vault-list-row">
      <button
        type="button"
        className="vault-list-open"
        data-vault={props.id}
        aria-labelledby={`${ids}-name`}
        aria-describedby={`${ids}-access`}
        onClick={props.onOpen}
      >
        {props.icon}
        <span id={`${ids}-name`} className="vault-list-name">
          {props.name}
        </span>
        <span id={`${ids}-access`} className="vault-list-access">
          {accessText(props.access)}
        </span>
      </button>
      <ItemsMenuButton
        className="vault-list-more"
        label={t(vaultListMessages.more)}
        sheetLabel={t(vaultListMessages.more)}
        sheetTitle={props.name}
        groups={[
          [{ label: t(vaultListMessages.open), icon: OpenIcon, run: props.onOpen }, ...first],
          ...others,
        ]}
      >
        <MoreIcon />
      </ItemsMenuButton>
    </li>
  );
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a vault deleted at `deletedAt` can still be restored, at `now`. */
const daysLeftText = (deletedAt: number, now = Date.now()): string => {
  const left = Math.ceil((deletedForGoodAt(deletedAt) - now) / DAY_MS);
  return left > 1
    ? t(deletedVaultsMessages.daysLeft, { count: left })
    : t(deletedVaultsMessages.lastDay);
};

/** 最近刪除的筆記庫（n）: a line under the vaults on the server, which shows the deleted ones once pressed. */
const RecentlyDeleted = (props: {
  readonly vaults: readonly DeletedVault[];
  readonly online: boolean;
  readonly onRestore: (vault: DeletedVault) => void;
}) => {
  const ids = useId();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="vault-list-deleted"
        aria-expanded={open}
        aria-controls={`${ids}-rows`}
        onClick={() => setOpen(!open)}
      >
        <ChevronIcon />
        {t(deletedVaultsMessages.recentlyDeleted, { count: props.vaults.length })}
      </button>
      <div id={`${ids}-rows`} hidden={!open}>
        <ul className="vault-list-rows">
          {props.vaults.map((vault) => (
            <li key={vault.id} className="vault-list-deleted-row">
              <span className="vault-list-name">{vault.name}</span>
              <span className="vault-list-access">{daysLeftText(vault.deletedAt)}</span>
              <button
                type="button"
                className="button"
                aria-label={t(deletedVaultsMessages.restoreNamed, { vault: vault.name })}
                aria-describedby={props.online ? undefined : `${ids}-off`}
                disabled={!props.online}
                onClick={() => props.onRestore(vault)}
              >
                {t(deletedVaultsMessages.restore)}
              </button>
            </li>
          ))}
        </ul>
        {!props.online && (
          <p id={`${ids}-off`} className="vault-list-note">
            {t(deletedVaultsMessages.restoreOffline)}
          </p>
        )}
      </div>
    </div>
  );
};

/** ›, which turns down once what is under it shows. */
const ChevronIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M6 3.5 10.5 8 6 12.5" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A folder, 16px, 1.5 stroke with round caps (Icons in docs/design-system.md). */
const FolderIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M2 4.5h4l1.5 1.5H14v6.5H2z"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** A cloud, for a vault on a server. */
const CloudIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M4.5 12.5h7a3 3 0 0 0 .4-6 4 4 0 0 0-7.7 1A2.5 2.5 0 0 0 4.5 12.5z"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
