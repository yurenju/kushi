import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import {
  createPublishFlow,
  type PublishFlow,
} from "@kushi/core/workflows/publishing/publish-flow.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { useNotices } from "../notice/notices.ts";
import { useOpening } from "../panes/panes.tsx";
import { goToPublishingSettings } from "../settings/go-to-publishing.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useSaving } from "../vault/saving-context.ts";
import { OverwriteDialog } from "./overwrite-dialog.tsx";
import { PublishDialog } from "./publish-dialog.tsx";
import { NOTICE, useCopyAddress } from "./published.tsx";
import { nameShown, publishingNoticesIn } from "./publishing-notices.ts";
import { UnpublishDialog } from "./unpublish-dialog.tsx";

/**
 * 發布… for the notes of `vault`, and 更新 and 取消發布 for those that are published: the publish screen (發布畫面), the
 * question before an article is taken down, and a notice
 * for what comes of it, which goes on while the person writes or leaves the
 * note. What was filled in is kept until the note is published. `inUse` is
 * the note the person is at. The vault stays the same for as long as this is on screen.
 */
export const usePublish = (
  vault: Vault,
  inUse: NotePath | undefined,
): Pick<PublishFlow, "start" | "takeDown"> & {
  /** The notes being published now, or whose articles are updated or taken down. */
  readonly underWay: ReadonlySet<NotePath>;
  readonly dialog: ReactNode;
} => {
  const { autosaves, openNotes, clock } = useSaving();
  const settings = useVaultSettings();
  const notices = useNotices();
  const opening = useOpening();
  const copyAddress = useCopyAddress();

  const [{ flow, tell }] = useState(() => {
    const remote = remoteOf(vault);
    const openSettings = () => goToPublishingSettings(opening);
    const say = publishingNoticesIn(notices, { copyAddress, openSettings });
    const made = createPublishFlow({
      ...{ source: remote?.publishing, remote, autosaves, openNotes, clock, settings },
      tell: say,
      openNote: (path) => opening.open({ kind: "file", path }),
      openSettings,
    });
    return { flow: made, tell: say };
  });
  const { screen, asking, takingDown, underWay, drafts } = useSyncExternalStore(
    flow.subscribe,
    flow.getSnapshot,
  );

  // Back from the vault list, a notice is still there, and the page its buttons were for is not.
  useEffect(() => {
    const leave = flow.enter();
    return () => {
      leave();
      const there = notices.list().find(({ key }) => key === NOTICE);
      if (there === undefined || there.tone === "info") return;
      const label = t(commonMessages.close);
      notices.show({ ...there, actions: [{ label, run: () => notices.dismiss(NOTICE) }] });
    };
  }, [flow, notices]);
  useEffect(() => flow.nowAt(inUse), [flow, inUse]);

  return {
    start: flow.start,
    takeDown: flow.takeDown,
    underWay,
    dialog: (
      <>
        {screen !== undefined && (
          <PublishDialog
            key={screen.path}
            path={screen.path}
            article={screen.article}
            day={localDay(clock.now())}
            draft={drafts.get(screen.path)}
            onPublish={(body, draft, images) => void flow.send({ ...screen, body, draft, images })}
            onGone={() => tell({ _tag: "NoteGone" })}
            onEnd={flow.screenClosed}
          />
        )}
        {asking !== undefined && (
          <OverwriteDialog
            key={asking.changed.state}
            note={nameShown(asking.path)}
            repo={settings.getSnapshot().publishing.repo}
            changed={asking.changed}
            onOverwrite={() => {
              const update = { overwrite: asking.changed.state };
              void flow.send({ ...asking, body: { ...asking.body, update } });
            }}
            onEnd={flow.askingClosed}
          />
        )}
        {takingDown !== undefined && (
          <UnpublishDialog
            // The one that asks again is another.
            key={`${takingDown.path} ${takingDown.again}`}
            note={nameShown(takingDown.path)}
            url={takingDown.url}
            repo={settings.getSnapshot().publishing.repo}
            removal={takingDown.removal}
            again={takingDown.again}
            onUnpublish={({ state }) => void flow.agreedTakingDown(takingDown, state)}
            onEnd={flow.takingDownClosed}
          />
        )}
      </>
    ),
  };
};
