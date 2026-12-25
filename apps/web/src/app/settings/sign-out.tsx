import { useRouteContext } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { ServerSignIn, SignOutEffects } from "../../adapters/vault-source.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { useNotices } from "../notice/notices.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { DialogWarning, useModalDialog } from "../shell/dialog.tsx";
import { forgetVaults } from "../storage/local-settings.ts";
import { useImportProgress } from "../vault/import-progress.ts";
import type { RemoteView } from "../vault/remote-status.ts";
import { useSaving } from "../vault/saving-context.ts";
import { hostOf } from "../vault/server-sign-in.tsx";
import { useVault } from "../vault/vault-context.ts";
import { Row } from "./setting-rows.tsx";
import { signOutMessages } from "./sign-out.messages.ts";

/**
 * 登出, last of what is about the Kushi server on the settings page: signs
 * this device out of `server`, which the open vault is on, once confirmed.
 * Nothing where the app has no way to sign in either.
 */
export const SignOutRow = (props: { readonly remote: RemoteView; readonly server: string }) => {
  const { vaultSource } = useRouteContext({ from: "__root__" });
  const { autosaves } = useSaving();
  const importing = useImportProgress() !== undefined;
  const [asking, setAsking] = useState(false);
  const signIn = vaultSource.server;
  if (signIn === undefined) return null;
  /** Asks once every change is written, so that those not sent are all counted; one not written says so itself. */
  const ask = async () => {
    await autosaves.flush();
    if (!autosaves.pending()) setAsking(true);
  };
  return (
    <Row
      name={t(signOutMessages.name)}
      description={t(importing ? signOutMessages.importing : signOutMessages.description)}
    >
      <button type="button" className="button" disabled={importing} onClick={() => void ask()}>
        {t(signOutMessages.ask)}
      </button>
      {asking && (
        <SignOutDialog
          remote={props.remote}
          server={props.server}
          signIn={signIn}
          onClose={() => setAsking(false)}
        />
      )}
    </Row>
  );
};

/**
 * Whether what is changed in the open vault is in a folder on this computer,
 * where it stays; it is not while the folder waits for the browser's permission.
 */
const keptInFolder = (remote: RemoteView): boolean =>
  remote.localFolder !== undefined && remote.needsPermission !== true;

/** How many changes signing out would lose: of the vault open now, and of the server's others. */
type Lost = { readonly here: number; readonly elsewhere: number };

const lostIn = ({ unsent }: SignOutEffects, remote: RemoteView): Lost => {
  const total = [...unsent.values()].reduce((sum, count) => sum + count, 0);
  const kept = unsent.get(remote.vaultId ?? "") ?? 0;
  // The browser may have refused to keep them: then only the open vault knows.
  return {
    here: keptInFolder(remote) ? kept : Math.max(kept, remote.pending),
    elsewhere: total - kept,
  };
};

/**
 * 登出「〈伺服器〉」？: the confirmation (Dialog in docs/design-system.md).
 * It says what goes and what stays, and warns of changes not sent to the
 * server yet, which are lost. It opens as it mounts; unmount it once it closes.
 */
const SignOutDialog = (props: {
  readonly remote: RemoteView;
  readonly server: string;
  readonly signIn: ServerSignIn;
  readonly onClose: () => void;
}) => {
  const { remote, signIn } = props;
  const { thumbnailCache } = useRouteContext({ from: "__root__" });
  const vault = useVault();
  const notices = useNotices();
  const { dialog } = useModalDialog();
  const ids = useId();
  const [effects, setEffects] = useState<SignOutEffects | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);

  // Again as changes are sent, so the warning goes once nothing would be lost.
  useEffect(() => {
    let live = true;
    const look = () =>
      void signIn.signOutEffects().then((now) => {
        if (live) setEffects(now);
      });
    look();
    const unsubscribe = remoteOf(vault)?.subscribe(look);
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, [signIn, vault]);

  const lost = effects === undefined ? undefined : lostIn(effects, remote);
  const losesChanges = lost !== undefined && lost.here + lost.elsewhere > 0;

  /** Unsent changes that stay in the folder on this computer the open vault syncs to. */
  const inFolder = keptInFolder(remote) ? remote.pending : 0;

  const signOut = async () => {
    if (effects === undefined) return;
    setLeaving(true);
    const signedOut = await signIn.signOut(effects.unsent, async (localFolders) => {
      forgetVaults(localFolders);
      await thumbnailCache.clear();
    });
    await match(signedOut, {
      // The page is loading again.
      Ok: async () => undefined,
      Err: async ({ error }) => {
        if (error._tag === "MoreUnsent") {
          // Another tab made some since: the person reads how many there are now.
          setEffects(await signIn.signOutEffects());
          setLeaving(false);
          return;
        }
        props.onClose();
        notices.show({
          key: "sign-out-failed",
          tone: "danger",
          text: t(signOutMessages.failed),
          actions: [
            { label: t(commonMessages.close), run: () => notices.dismiss("sign-out-failed") },
          ],
        });
      },
    });
  };

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${ids}-title`}
      closedby={leaving ? "none" : "any"}
      // Once under way it cannot be called off, and what is typed behind it would be lost.
      onClose={() => (leaving ? dialog.current?.showModal() : props.onClose())}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {t(signOutMessages.title, { server: hostOf(props.server) })}
      </h1>
      <div role="status">
        {losesChanges && (
          <DialogWarning>
            {lost.here > 0 && <div>{t(signOutMessages.unsentHere, { count: lost.here })}</div>}
            {lost.elsewhere > 0 && (
              <div>{t(signOutMessages.unsentElsewhere, { count: lost.elsewhere })}</div>
            )}
          </DialogWarning>
        )}
      </div>
      <p className="dialog-text">{t(signOutMessages.whatGoes)}</p>
      {effects?.folders.map((folder) => (
        <p key={folder} className="dialog-text">
          {folder === remote.localFolder && inFolder > 0
            ? t(signOutMessages.folderStaysUnsent, { folder, count: inFolder })
            : t(signOutMessages.folderStays, { folder })}
        </p>
      ))}
      {!remote.online && <p className="dialog-text">{t(signOutMessages.offline)}</p>}
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          disabled={leaving}
          onClick={() => dialog.current?.close()}
        >
          {t(commonMessages.cancel)}
        </button>
        <button
          type="button"
          className={losesChanges ? "button button-danger" : "button button-primary"}
          disabled={lost === undefined || leaving}
          onClick={() => void signOut()}
        >
          {t(
            leaving
              ? signOutMessages.leaving
              : losesChanges
                ? signOutMessages.confirmLosing
                : signOutMessages.confirm,
          )}
        </button>
      </div>
    </dialog>
  );
};
