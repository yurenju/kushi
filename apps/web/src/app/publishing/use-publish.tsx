import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type ChangedElsewhere,
  isWebAddress,
  type Removal,
} from "@kushi/core/core/publishing/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import {
  nameOf,
  type NotePath,
  type Vault,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import {
  type PublishedArticle,
  type PublishedAt,
  publishedAt,
} from "@kushi/core/editor/core/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import type { PublishBody, PublishedBody } from "@kushi/core/sync/publishing-http.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { namesInRow, sentences } from "../joining.ts";
import { type NoticeAction, useNotices } from "../notice/notices.ts";
import { useOpening } from "../panes/panes.tsx";
import { goToPublishingSettings } from "../settings/go-to-publishing.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useSaving } from "../vault/saving-context.ts";
import { OverwriteDialog } from "./overwrite-dialog.tsx";
import { type Draft, PublishDialog } from "./publish-dialog.tsx";
import { IN_SETTINGS, type NotPublished, onceSent, REASONS } from "./publish-note.ts";
import { NOTICE, openArticle, useCopyAddress } from "./published.tsx";
import { isReady } from "./publishing-state.ts";
import { publishingMessages } from "./publishing.messages.ts";
import { UnpublishDialog } from "./unpublish-dialog.tsx";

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

/** What is sent of the note at `path`: what the person saw, and filled in. */
type Sending = {
  readonly path: NotePath;
  readonly body: PublishBody;
  readonly draft: Draft;
  readonly images: readonly NotePath[];
  /** The article it is to update, as it was then; undefined for the first time. */
  readonly article: PublishedArticle | undefined;
};

/** An article to take down (取消發布), as the person is asked about it. */
type TakingDown = {
  readonly path: NotePath;
  /** Its address, when that was asked for. */
  readonly url: PublishedAt["url"];
  /** What would go with it; undefined while it is looked for. */
  readonly removal: Removal | undefined;
  /** It was agreed to, and what would go is another since. */
  readonly again: boolean;
};

/** Whether what was sent of an article is another in `now` than in `before`; undefined: it was not published. */
const isSentSince = (before: PublishedArticle | undefined, now: PublishedArticle): boolean => {
  const sent = ({ files }: PublishedArticle) =>
    JSON.stringify(files?.map(({ path, blob }) => [path, blob]));
  return before === undefined || sent(before) !== sent(now);
};

/**
 * 發布… for the notes of `vault`, and 更新 and 取消發布 for those that are published: the publish screen (發布畫面), the
 * question before an article is taken down, and a notice
 * for what comes of it, which goes on while the person writes or leaves the
 * note. What was filled in is kept until the note is published. `inUse` is
 * the note the person is at.
 */
export const usePublish = (
  vault: Vault,
  inUse: NotePath | undefined,
): {
  /** Opens the publish screen for the note open at `path`, to publish or to update it; the settings, where they do not say enough. */
  readonly start: (path: NotePath) => Promise<void>;
  /** Asks whether to take the article of the note open at `path` down (取消發布), telling what goes with it. */
  readonly takeDown: (path: NotePath) => Promise<void>;
  /** The notes being published now, or whose articles are updated or taken down. */
  readonly underWay: ReadonlySet<NotePath>;
  readonly dialog: ReactNode;
} => {
  const { autosaves, openNotes, clock } = useSaving();
  const settings = useVaultSettings();
  const notices = useNotices();
  const opening = useOpening();
  const [shownFor, setShownFor] = useState<{
    readonly path: NotePath;
    readonly article: PublishedArticle | undefined;
  }>();
  /** What waits for the person to agree that it writes over a change made elsewhere. */
  const [asking, setAsking] = useState<Sending & { readonly changed: ChangedElsewhere }>();
  const [takingDown, setTakingDown] = useState<TakingDown>();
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

  const noteInUse = useRef(inUse);
  useEffect(() => {
    noteInUse.current = inUse;
  }, [inUse]);

  /** The notes sent with nobody told how it ended, each with its article before that: it may be all done by now. */
  const unheard = useRef(new Map<NotePath, PublishedArticle | undefined>());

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
    const [asked] = await Promise.all([source.read(path), settings.read()]);
    const article = asked?.article;
    if (asked?.unfinished === true) {
      // Whatever the note says by now, it is what was sent then that is completed.
      const nothing = { day: localDay(clock.now()), name: "", answers: {}, hash: "" };
      const isUpdate = article !== undefined;
      const body = { ...nothing, ...(isUpdate ? { update: {} } : {}) };
      const outcome = await run(path, isUpdate ? "updating" : "publishing", () =>
        source.publish(path, body),
      );
      if (outcome._tag === "Err" && outcome.error.unfinished) unheard.current.set(path, article);
      else unheard.current.delete(path);
      if (outcome._tag === "Ok") {
        done(path, isUpdate, outcome.value);
        return;
      }
      if (outcome.error.why !== "outdated") {
        failed(path, outcome.error);
        return;
      }
      // It came to nothing.
      notices.dismiss(NOTICE);
    }
    if (asked !== undefined && unheard.current.has(path)) {
      const before = unheard.current.get(path);
      unheard.current.delete(path);
      if (article !== undefined && isSentSince(before, article)) {
        const url = publishedAt(openNotes.get(path)?.text() ?? "")?.url ?? "";
        done(path, before !== undefined, { url, earlier: true, written: true });
        return;
      }
    }
    const note = await opened(path);
    const shown = source.getSnapshot();
    if (shown === undefined) return;
    if (note === undefined) {
      tell(t(publishingMessages.gone));
      return;
    }
    const at = publishedAt(note.text());
    if (shown.token === undefined) cannotAsk(path);
    else if (at !== undefined && shown.updates !== true) tell(t(publishingMessages.cannotUpdate));
    else if (!isReady(settings.getSnapshot(), shown)) goToPublishingSettings(opening);
    else if (asked === undefined) cannotAsk(path);
    else if (at === undefined) setShownFor({ path, article: undefined });
    // The server has not got what the note says of it.
    else if (article?.to !== at.to) failed(path, { why: "notOnServer", unfinished: false });
    else setShownFor({ path, article });
  };

  /** The question that waits for what would go; undefined once it is closed. */
  const looking = useRef<TakingDown>(undefined);

  const takeDown = async (path: NotePath): Promise<void> => {
    if (source === undefined) return;
    notices.dismiss(NOTICE);
    const { url } = publishedAt(openNotes.get(path)?.text() ?? "") ?? {};
    const asked: TakingDown = { path, url, removal: undefined, again: false };
    looking.current = asked;
    setTakingDown(asked);
    const outcome = await source.unpublish(path, {});
    // Closed meanwhile, it stays so, and only what was done is told: an earlier try is completed.
    const isOpen = looking.current === asked;
    if (!isOpen && outcome._tag === "Err") return;
    const removal = outcome._tag === "Err" ? outcome.error.removal : undefined;
    if (isOpen) setTakingDown(removal && { ...asked, removal });
    if (removal !== undefined) return;
    match(outcome, {
      Ok: ({ value }) => done(path, false, value),
      Err: ({ error }) => {
        if (error.why === "noAnswer") cannotAsk(path, takeDown);
        else failed(path, error, takeDown);
      },
    });
  };

  const agreedTakingDown = async ({ path, url }: TakingDown, agreed: string): Promise<void> => {
    if (remote === undefined || source === undefined) return panic("unpublished with no server");
    const outcome = await run(path, "unpublishing", () =>
      onceSent({ path }, () => source.unpublish(path, { agreed }), {
        ...{ remote, autosaves, openNotes, clock },
      }),
    );
    match(outcome, {
      Ok: ({ value }) => done(path, false, value),
      Err: ({ error }) => {
        const { removal } = error;
        if (removal === undefined) failed(path, error, takeDown);
        else {
          askOver(path, () => setTakingDown({ path, url, removal, again: true }), {
            text: t(publishingMessages.unpublishAgain, { note: nameShown(path) }),
            label: t(publishingMessages.unpublishLook),
          });
        }
      },
    });
  };

  /** Asks about the note at `path`, or while the person is at another, tells of it in a notice that asks. */
  const askOver = (
    path: NotePath,
    asks: () => void,
    { text, label }: { readonly text: string; readonly label: string },
  ) => {
    const ask = () => {
      notices.dismiss(NOTICE);
      asks();
    };
    if (isShown.current && noteInUse.current === path) {
      ask();
      return;
    }
    // Over another note, it would come between the person and what is typed there.
    const actions = isShown.current ? [{ label, run: ask }, close] : [close];
    notices.show({ key: NOTICE, tone: "warn", text, actions });
  };

  const tryAgain = (path: NotePath, act = start): NoticeAction => ({
    label: t(commonMessages.tryAgain),
    run: () => void act(path),
  });

  /** The server did not say how the note stands. */
  const cannotAsk = (path: NotePath, act = start) =>
    tell(t(publishingMessages.cannotAsk), isShown.current ? [tryAgain(path, act), close] : [close]);

  /** Tells why it was not done, with a button to `act` again. */
  const failed = (
    path: NotePath,
    { why, unfinished, occupied = [] }: NotPublished,
    act = start,
  ) => {
    const note = nameShown(path);
    const isDown = act === takeDown;
    const actions = (...others: readonly NoticeAction[]) =>
      isShown.current ? [...others, close] : [close];
    if (why === "published") {
      tell(t(publishingMessages.already, { note }));
      return;
    }
    if (why === "notPublished") {
      tell(t(publishingMessages.notPublished, { note }));
      return;
    }
    const again = tryAgain(path, act);
    const unheardOf = {
      underWay: publishingMessages.beingPublished,
      unsure: publishingMessages[isDown ? "unpublishUnsure" : "unsure"],
      noAnswer: publishingMessages[isDown ? "unpublishNoAnswer" : "noAnswer"],
    };
    notices.show({
      key: NOTICE,
      ...(why === "unsure" || why === "noAnswer" || why === "underWay"
        ? {
            tone: "warn",
            text: t(unheardOf[why], { note }),
            actions: actions(again),
          }
        : {
            tone: "danger",
            text: sentences(
              why === "occupied"
                ? t(publishingMessages.occupied, {
                    count: occupied.length,
                    names: namesInRow(occupied),
                  })
                : why === "otherArticles"
                  ? t(publishingMessages.unpublishOtherArticles, { names: namesInRow(occupied) })
                  : isDown && why === "outdated"
                    ? t(publishingMessages.unpublishOutdated)
                    : t(REASONS[why] ?? publishingMessages.obstacles),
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

  const done = (
    path: NotePath,
    isUpdate: boolean,
    { url, earlier, unchanged, written, unpublished }: PublishedBody,
  ) => {
    // What was last sent is another by now.
    void source?.read(path);
    setDrafts((last) => new Map([...last].filter(([each]) => each !== path)));
    if (unpublished !== undefined) {
      tell(
        sentences(
          t(publishingMessages[earlier ? "unpublishedEarlier" : "unpublished"], {
            note: nameShown(path),
          }),
          written ? undefined : t(publishingMessages.notCleared),
        ),
      );
      return;
    }
    const said = t(
      publishingMessages[
        unchanged === true
          ? "unchangedInRepo"
          : isUpdate
            ? earlier
              ? "updatedEarlier"
              : "updated"
            : earlier
              ? "doneEarlier"
              : "done"
      ],
      { note: nameShown(path) },
    );
    tell(
      sentences(said, written ? undefined : t(publishingMessages.notWritten)),
      isWebAddress(url) ? articleActions(url, copyAddress) : undefined,
    );
  };

  /** Does `act`, which does with the note at `path` what is `said`, with that in a notice while it goes on. */
  const run = async <Outcome,>(
    path: NotePath,
    said: "publishing" | "publishingImages" | "updating" | "updatingImages" | "unpublishing",
    act: () => Promise<Outcome>,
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

  const send = async (sending: Sending): Promise<void> => {
    const { path, body, draft, images, article } = sending;
    const isUpdate = body.update !== undefined;
    if (remote === undefined || source === undefined) return panic("published with no server");
    setDrafts((last) => new Map(last).set(path, draft));
    const doing = isUpdate ? "updating" : "publishing";
    const outcome = await run(path, images.length > 0 ? `${doing}Images` : doing, () =>
      onceSent({ path, images }, () => source.publish(path, body), {
        ...{ remote, autosaves, openNotes, clock },
      }),
    );
    if (outcome._tag === "Err" && outcome.error.unfinished) unheard.current.set(path, article);
    else unheard.current.delete(path);
    match(outcome, {
      Ok: ({ value }) => done(path, isUpdate, value),
      Err: ({ error }) => {
        if (error.changed === undefined || !isShown.current) {
          failed(path, error);
          return;
        }
        const { changed } = error;
        askOver(path, () => setAsking({ ...sending, changed }), {
          text: t(publishingMessages.changedMeanwhile, { note: nameShown(path) }),
          label: t(publishingMessages.chooseReplace),
        });
      },
    });
  };

  return {
    start,
    takeDown,
    underWay,
    dialog: (
      <>
        {shownFor !== undefined && (
          <PublishDialog
            key={shownFor.path}
            path={shownFor.path}
            article={shownFor.article}
            day={localDay(clock.now())}
            draft={drafts.get(shownFor.path)}
            onPublish={(body, draft, images) => void send({ ...shownFor, body, draft, images })}
            onGone={() => tell(t(publishingMessages.gone))}
            onEnd={() => setShownFor(undefined)}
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
              void send({ ...asking, body: { ...asking.body, update } });
            }}
            onEnd={() => setAsking(undefined)}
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
            onUnpublish={({ state }) => void agreedTakingDown(takingDown, state)}
            onEnd={() => {
              looking.current = undefined;
              setTakingDown(undefined);
            }}
          />
        )}
      </>
    ),
  };
};
