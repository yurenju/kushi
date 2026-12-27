import { type ReactNode, useId, useState } from "react";
import type { OfflineAccess } from "../../adapters/remote-vault.ts";
import type {
  ServerSignIn,
  ServerVaultRow,
  ServerVaults,
  VaultList,
} from "../../adapters/vault-source.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import type { LocalCopyRecord } from "../../adapters/local-copy-memory.ts";
import { OfflineIcon, OpenIcon } from "../menu-icons.tsx";
import { ItemsMenuButton } from "../shell/menu-button.tsx";
import { MoreIcon } from "../icons.tsx";
import { timeSince } from "../shell/sync-state.ts";
import { OfflineAccessDialog } from "../shell/offline-access-dialog.tsx";
import { CreateServerVault, hostOf, ServerConnect, troubleText } from "./server-sign-in.tsx";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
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
  /** Asks for a folder on this computer and opens it. */
  readonly onPickFolder: () => void;
  /** The Kushi server, where the app offers it. */
  readonly server?: {
    readonly signIn: ServerSignIn;
    readonly onChoose: (vault: ServerVaultRow) => void;
    /** Creates a vault and opens it; false when the server would not. */
    readonly onCreate: (name: string) => Promise<boolean>;
    readonly onSetOfflineAccess: (vault: ServerVaultRow, access: OfflineAccess) => void;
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
  const nothingYet = list.folders.length === 0 && list.server === undefined;
  return (
    <div className="vault-list">
      {nothingYet && <p>{t(firstStep(list.canOpenFolders, server !== undefined))}</p>}
      {list.folders.length > 0 && (
        <Group heading={t(vaultListMessages.folders)}>
          <ul className="vault-list-rows">
            {list.folders.map((folder) => (
              <Row
                key={folder.id}
                name={folder.name}
                icon={<FolderIcon />}
                access={{ _tag: "Local" }}
                onOpen={() => props.onOpenFolder(folder.id)}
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
    </div>
  );
};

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
  readonly onRetry: () => void;
}) => {
  const { vaults } = props;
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
                name={vault.name}
                icon={<CloudIcon />}
                access={{
                  _tag: "Remote",
                  offlineAccess: vault.offlineAccess,
                  ...(vault.localCopy === undefined ? {} : { localCopy: vault.localCopy }),
                }}
                onOpen={() => props.onChoose(vault)}
                onOfflineAccess={() => props.onOfflineAccess(vault)}
              />
            ))}
          </ul>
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
 * device keeps it as its description. A vault on a server has ⋯ at its
 * end, with 打開 and 離線存取…, in the phone layout under the vault's name.
 */
const Row = (props: {
  readonly name: string;
  readonly icon: ReactNode;
  readonly access: RowAccess;
  readonly onOpen: () => void;
  readonly onOfflineAccess?: () => void;
}) => {
  const ids = useId();
  const { onOfflineAccess } = props;
  return (
    <li className="vault-list-row">
      <button
        type="button"
        className="vault-list-open"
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
      {onOfflineAccess !== undefined && (
        <ItemsMenuButton
          className="vault-list-more"
          label={t(vaultListMessages.more)}
          sheetLabel={t(vaultListMessages.more)}
          sheetTitle={props.name}
          groups={[
            [
              { label: t(vaultListMessages.open), icon: OpenIcon, run: props.onOpen },
              {
                label: t(vaultListMessages.offlineAccess),
                icon: OfflineIcon,
                run: onOfflineAccess,
              },
            ],
          ]}
        >
          <MoreIcon />
        </ItemsMenuButton>
      )}
    </li>
  );
};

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
