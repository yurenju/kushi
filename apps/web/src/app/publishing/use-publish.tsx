import { type ReactNode, useState } from "react";
import { isWebAddress } from "@kushi/core/core/publishing/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import {
  nameOf,
  type NotePath,
  type Vault,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { publishedAt } from "@kushi/core/editor/core/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import type { PublishBody, PublishedBody } from "@kushi/core/sync/publishing-http.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { sentences } from "../joining.ts";
import { type NoticeAction, useNotices } from "../notice/notices.ts";
import { useOpening } from "../panes/panes.tsx";
import { goToPublishingSettings } from "../settings/go-to-publishing.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useSaving } from "../vault/saving-context.ts";
import { type Draft, PublishDialog } from "./publish-dialog.tsx";
import { IN_SETTINGS, type NotPublished, publishNote, REASONS } from "./publish-note.ts";
import { copyAddress, openArticle } from "./published.tsx";
import { isReady } from "./publishing-state.ts";
import { publishingMessages } from "./publishing.messages.ts";

const NOTICE = "publishing";

/** The buttons for an article at `url`: 打開文章, 複製網址. */
const articleActions = (url: string): readonly NoticeAction[] => [
  {
    label: t(publishingMessages.openArticle),
    run: () => openArticle(url),
  },
  {
    label: t(publishingMessages.copyAddress),
    run: () => void copyAddress(url),
  },
];

/**
 * 發布… for the notes of `vault`: the publish screen (發布畫面), and a notice
 * for what comes of it, which goes on while the person writes or leaves the
 * note. What was filled in is kept until the note is published.
 */
export const usePublish = (
  vault: Vault,
): {
  /** Opens the publish screen for the note open at `path`; the settings, where they do not say enough. */
  readonly start: (path: NotePath) => Promise<void>;
  /** The notes being published now. */
  readonly underWay: ReadonlySet<NotePath>;
  readonly dialog: ReactNode;
} => {
  const { autosaves, openNotes, clock } = useSaving();
  const settings = useVaultSettings();
  const notices = useNotices();
  const opening = useOpening();
  const [shownFor, setShownFor] = useState<NotePath>();
  const [underWay, setUnderWay] = useState<ReadonlySet<NotePath>>(new Set());
  const [drafts, setDrafts] = useState<ReadonlyMap<NotePath, Draft>>(new Map());
  const remote = remoteOf(vault);
  const source = remote?.publishing;

  const nameShown = (path: NotePath) => withoutNoteExtension(nameOf(path));
  const tell = (text: string, actions?: readonly NoticeAction[]) =>
    notices.show({ key: NOTICE, tone: "info", text, ...(actions && { actions }) });
  const close = { label: t(commonMessages.close), run: () => notices.dismiss(NOTICE) };

  const start = async (path: NotePath): Promise<void> => {
    if (source === undefined) return;
    notices.dismiss(NOTICE);
    await Promise.all([
      settings.read(),
      source.getSnapshot()?.token === undefined ? source.read() : undefined,
    ]);
    const note = openNotes.get(path);
    const shown = source.getSnapshot();
    if (note === undefined || shown === undefined) return;
    if (publishedAt(note.text()) !== undefined) {
      tell(t(publishingMessages.already, { note: nameShown(path) }));
    } else if (shown.token === undefined) tell(t(publishingMessages.cannotAsk));
    else if (isReady(settings.getSnapshot(), shown)) setShownFor(path);
    else goToPublishingSettings(opening);
  };

  const failed = (path: NotePath, why: NotPublished) => {
    const note = nameShown(path);
    if (why === "published") {
      tell(t(publishingMessages.already, { note }));
      return;
    }
    const again = { label: t(commonMessages.tryAgain), run: () => void start(path) };
    notices.show({
      key: NOTICE,
      ...(why === "unsure" || why === "noAnswer"
        ? {
            tone: "warn",
            text: t(publishingMessages[why], { note }),
            actions: [again, close],
          }
        : {
            tone: "danger",
            text: sentences(
              t(REASONS[why] ?? publishingMessages.obstacles),
              t(publishingMessages.unchanged),
            ),
            actions: [
              ...(IN_SETTINGS.has(why)
                ? [
                    {
                      label: t(publishingMessages.openSettings),
                      run: () => {
                        notices.dismiss(NOTICE);
                        goToPublishingSettings(opening);
                      },
                    },
                  ]
                : []),
              again,
              close,
            ],
          }),
    });
  };

  const published = (path: NotePath, { url, earlier, written }: PublishedBody) => {
    setDrafts((last) => new Map([...last].filter(([each]) => each !== path)));
    const said = t(earlier ? publishingMessages.doneEarlier : publishingMessages.done, {
      note: nameShown(path),
    });
    tell(
      sentences(said, written ? undefined : t(publishingMessages.notWritten)),
      isWebAddress(url) ? articleActions(url) : undefined,
    );
  };

  const send = async (path: NotePath, body: PublishBody, draft: Draft): Promise<void> => {
    if (remote === undefined || source === undefined) return panic("published with no server");
    setDrafts((last) => new Map(last).set(path, draft));
    setUnderWay((last) => new Set(last).add(path));
    notices.show({
      key: NOTICE,
      tone: "info",
      text: t(publishingMessages.publishing, { note: nameShown(path) }),
      stays: true,
    });
    const outcome = await publishNote(
      { path, body },
      { source, remote, autosaves, openNotes, clock },
    );
    setUnderWay((last) => new Set([...last].filter((each) => each !== path)));
    match(outcome, {
      Ok: ({ value }) => published(path, value),
      Err: ({ error }) => failed(path, error),
    });
  };

  return {
    start,
    underWay,
    dialog: shownFor !== undefined && (
      <PublishDialog
        key={shownFor}
        path={shownFor}
        day={localDay(clock.now())}
        draft={drafts.get(shownFor)}
        onPublish={(body, draft) => void send(shownFor, body, draft)}
        onGone={() => tell(t(publishingMessages.gone))}
        onEnd={() => setShownFor(undefined)}
      />
    ),
  };
};
