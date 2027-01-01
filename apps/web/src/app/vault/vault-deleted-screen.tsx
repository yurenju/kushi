import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RemoteStatus } from "../../adapters/remote-vault.ts";
import type {
  ServerSignIn,
  VaultDeletedElsewhere,
  VaultList,
} from "../../adapters/vault-source.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import type { VaultSummary } from "@kushi/core/sync/http-server-vault.ts";
import type { Deletion } from "@kushi/core/sync/server-vaults.ts";
import { browserIn } from "@kushi/core/sync/device-name.ts";
import { activityMessages } from "../activity/activity.messages.ts";
import { longDate, timeOfDay } from "../days/day-text.ts";
import { DialogWarning } from "../shell/dialog.tsx";
import { useOnline } from "../shell/use-online.ts";
import { deletedVaultsMessages } from "./deleted-vaults.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** How often it looks whether the vault was restored on another device. */
const LOOK_EVERY_MS = 60_000;

/** The device that deleted it, as the server keeps it, in the interface's language. */
const deviceText = (by: string): string => {
  const known = browserIn(by);
  // Only a Kushi app deletes a vault, so the app before it is not worth a word.
  return known === undefined
    ? by
    : t(activityMessages.device, { browser: known.browser, system: known.system });
};

/** When and where the vault was deleted, at `now`. */
const deletedText = ({ deletedAt, by }: Deletion, now: Date): string => {
  const at = new Date(deletedAt);
  const time = timeOfDay(at);
  const [day, today] = [localDay(at), localDay(now)];
  const device = by === undefined || by === "" ? undefined : deviceText(by);
  if (day === today) {
    return device === undefined
      ? t(deletedVaultsMessages.goneToday, { time })
      : t(deletedVaultsMessages.goneTodayBy, { time, device });
  }
  const date = longDate(day, today);
  return device === undefined
    ? t(deletedVaultsMessages.gone, { date, time })
    : t(deletedVaultsMessages.goneBy, { date, time, device });
};

/**
 * In place of a vault that was open here and was deleted from the server
 * (VaultList in docs/design-system.md): when and on which device, what
 * became of what this device has of it, and the two ways on. Restored on
 * another device meanwhile, it opens again by itself.
 */
export const VaultDeletedScreen = (props: {
  readonly deleted: VaultDeletedElsewhere;
  /** The time now. */
  readonly now: Date;
  readonly server: ServerSignIn;
  /** Every vault there is now, as the vault list asks for it. */
  readonly list: () => Promise<VaultList>;
  /** How the vault, where it was open, still stands with its server. */
  readonly remote?: RemoteStatus | undefined;
  /** The vault is there again. */
  readonly onOpen: (vault: VaultSummary) => void;
  readonly onList: () => void;
}) => {
  const { deleted, server, remote } = props;
  const { vault, unsent, folder } = deleted;
  const online = useOnline();
  const [restoring, setRestoring] = useState<"now" | "failed" | undefined>(undefined);
  /** Whether this screen was left: it is opened again once, whoever finds out first that it is there. */
  const left = useRef(false);
  const leave = (then: () => void) => {
    if (left.current) return;
    left.current = true;
    then();
  };

  const look = useEffectEvent(async () => {
    const { server: at } = await props.list();
    if (at?._tag !== "SignedIn" || at.deleted === undefined) return;
    const there = at.vaults.find(({ id }) => id === vault.id);
    if (there !== undefined) leave(() => props.onOpen({ id: there.id, name: there.name }));
    // Deleted for good by now.
    else if (!at.deleted.some(({ id }) => id === vault.id)) leave(props.onList);
  });
  useEffect(() => {
    const onFocus = () => void look();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    const looking = setInterval(onFocus, LOOK_EVERY_MS);
    const unsubscribe = remote?.subscribe(() => {
      if (remote.deleted?.() === undefined) void look();
    });
    return () => {
      clearInterval(looking);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      unsubscribe?.();
    };
  }, [remote]);

  const restore = async () => {
    setRestoring("now");
    const restored = await server.restore(vault);
    if (restored._tag === "Ok") leave(() => props.onOpen(restored.value));
    else setRestoring("failed");
  };

  const problem = !online
    ? t(deletedVaultsMessages.restoreOffline)
    : restoring === "failed"
      ? t(deletedVaultsMessages.notRestored, { vault: vault.name })
      : undefined;
  const title = useRef<HTMLHeadingElement>(null);
  // What had the focus is gone with the vault: read on from here.
  useEffect(() => title.current?.focus(), []);

  return (
    <main className="vault-deleted">
      <h1 ref={title} tabIndex={-1}>
        {t(deletedVaultsMessages.goneTitle, { vault: vault.name })}
      </h1>
      <p>{deletedText(vault, props.now)}</p>
      {unsent > 0 && (
        <DialogWarning>{t(deletedVaultsMessages.goneUnsent, { count: unsent })}</DialogWarning>
      )}
      {folder !== undefined && <p>{t(deletedVaultsMessages.goneFolder, { folder })}</p>}
      <div className="vault-deleted-actions">
        <button
          type="button"
          className="button button-primary"
          disabled={restoring === "now"}
          onClick={() => leave(props.onList)}
        >
          {t(deletedVaultsMessages.backToList)}
        </button>
        <button
          type="button"
          className="button"
          disabled={!online || restoring === "now"}
          onClick={() => void restore()}
        >
          {t(deletedVaultsMessages.restoreVault)}
        </button>
      </div>
      <div role="status">{problem !== undefined && <p>{problem}</p>}</div>
    </main>
  );
};
