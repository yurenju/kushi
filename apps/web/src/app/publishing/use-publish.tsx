import { type ReactNode, useEffect, useRef, useState } from "react";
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
import { NOTICE, openArticle, useCopyAddress } from "./published.tsx";
import { isReady } from "./publishing-state.ts";
import { publishingMessages } from "./publishing.messages.ts";

/** How long a note may take to open. */
const OPENS_WITHIN_MS = 10_000;

/** The buttons for an article at `url`: 打開文章, 複製網址. */
const articleActions = (url: string, copy: (url: string) => void): readonly NoticeAction[] => [
  {
    label: t(publishingMessages.openArticle),
    run: () => openArticle(url),
  },
  {
    label: t(publishingMessages.copyAddress),
    run: () => copy(url),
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
  const copyAddress = useCopyAddress();

  // Back from the vault list, a notice is still there, and the page its buttons were for is not.
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
      const there = notices.list().find(({ key }) => key === NOTICE);
      if (there === undefined || there.tone === "info") return;
      const label = t(commonMessages.close);
      notices.show({ ...there, actions: [{ label, run: () => notices.dismiss(NOTICE) }] });
    };
  }, [notices]);

  /** The note at `path`, opened when it was left meanwhile; undefined when it does not open. */
  const opened = (path: NotePath) => {
    if (openNotes.get(path) === undefined) opening.open({ kind: "file", path });
    return new Promise<ReturnType<typeof openNotes.get>>((resolve) => {
      const look = () => {
        const note = openNotes.get(path);
        if (note !== undefined) end(note);
      };
      const end = (note: ReturnType<typeof openNotes.get>) => {
        stop();
        cancel();
        resolve(note);
      };
      const stop = openNotes.subscribe(look);
      const cancel = clock.after(OPENS_WITHIN_MS, () => end(undefined));
      look();
    });
  };

  const start = async (path: NotePath): Promise<void> => {
    if (source === undefined) return;
    notices.dismiss(NOTICE);
    const [unfinished] = await Promise.all([source.read(path), settings.read()]);
    if (unfinished) {
      // Whatever the note says by now, it is what was sent then that is completed.
      const nothing = { day: localDay(clock.now()), name: "", answers: {}, hash: "" };
      const outcome = await run(path, () => source.publish(path, nothing));
      if (outcome._tag === "Ok") {
        published(path, outcome.value);
        return;
      }
      if (outcome.error.why !== "outdated") {
        failed(path, outcome.error);
        return;
      }
      // It came to nothing.
      notices.dismiss(NOTICE);
    }
    const note = await opened(path);
    const shown = source.getSnapshot();
    if (shown === undefined) return;
    if (note === undefined) {
      tell(t(publishingMessages.gone));
      return;
    }
    if (publishedAt(note.text()) !== undefined) {
      tell(t(publishingMessages.already, { note: nameShown(path) }));
      return;
    }
    if (shown.token === undefined) tell(t(publishingMessages.cannotAsk));
    else if (isReady(settings.getSnapshot(), shown)) setShownFor(path);
    else goToPublishingSettings(opening);
  };

  const failed = (path: NotePath, { why, unfinished }: NotPublished) => {
    const note = nameShown(path);
    const actions = (...others: readonly NoticeAction[]) =>
      isShown.current ? [...others, close] : [close];
    if (why === "published") {
      tell(t(publishingMessages.already, { note }));
      return;
    }
    const again = { label: t(commonMessages.tryAgain), run: () => void start(path) };
    notices.show({
      key: NOTICE,
      ...(why === "unsure" || why === "noAnswer" || why === "underWay"
        ? {
            tone: "warn",
            text: t(publishingMessages[why === "underWay" ? "beingPublished" : why], { note }),
            actions: actions(again),
          }
        : {
            tone: "danger",
            text: sentences(
              t(REASONS[why] ?? publishingMessages.obstacles),
              unfinished
                ? t(publishingMessages.mayBePublished)
                : why === "notSaved" || why === "notOnServer"
                  ? undefined
                  : t(publishingMessages.unchanged),
            ),
            actions: actions(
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
            ),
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
      isWebAddress(url) ? articleActions(url, copyAddress) : undefined,
    );
  };

  /** Does `act`, which publishes the note at `path`, with a notice that it goes on. */
  const run = async <Outcome,>(
    path: NotePath,
    act: () => Promise<Outcome>,
    said: "publishing" | "publishingImages" = "publishing",
  ): Promise<Outcome> => {
    setUnderWay((last) => new Set(last).add(path));
    notices.show({
      key: NOTICE,
      tone: "info",
      text: t(publishingMessages[said], { note: nameShown(path) }),
      stays: true,
    });
    const outcome = await act();
    setUnderWay((last) => new Set([...last].filter((each) => each !== path)));
    return outcome;
  };

  const send = async (
    path: NotePath,
    body: PublishBody,
    draft: Draft,
    images: readonly NotePath[],
  ): Promise<void> => {
    if (remote === undefined || source === undefined) return panic("published with no server");
    setDrafts((last) => new Map(last).set(path, draft));
    const outcome = await run(
      path,
      () => publishNote({ path, body, images }, { source, remote, autosaves, openNotes, clock }),
      images.length > 0 ? "publishingImages" : "publishing",
    );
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
        onPublish={(body, draft, images) => void send(shownFor, body, draft, images)}
        onGone={() => tell(t(publishingMessages.gone))}
        onEnd={() => setShownFor(undefined)}
      />
    ),
  };
};
