/** What is said of publishing (發布) a note: why it is off, and what came of it. */
import { isWebAddress } from "@kushi/core/core/publishing/index.ts";
import { nameOf, type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { PublishedBody } from "@kushi/core/sync/publishing-http.ts";
import type { NotPublished, Why } from "@kushi/core/workflows/publishing/publish-note.ts";
import type { PublishingNews } from "@kushi/core/workflows/publishing/publishing-news.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { namesInRow, sentences } from "../joining.ts";
import type { NoticeAction, Notices } from "../notice/notices.ts";
import { NOTICE, openArticle } from "./published.tsx";
import { publishingMessages } from "./publishing.messages.ts";

/** Why 發布… is off. */
export const PUBLISHING_OFF = {
  offline: publishingMessages.offline,
  firstSync: publishingMessages.firstSync,
  unsynced: publishingMessages.unsynced,
  unsyncedInside: publishingMessages.unsynced,
  underWay: publishingMessages.underWay,
};
/** Why 更新網站上的文章… is. */
export const UPDATING_OFF: Readonly<Record<keyof typeof PUBLISHING_OFF, Message>> = {
  offline: publishingMessages.updateOffline,
  firstSync: publishingMessages.updateFirstSync,
  unsynced: publishingMessages.updateUnsynced,
  unsyncedInside: publishingMessages.updateUnsynced,
  underWay: publishingMessages.beingSent,
};

/** Why 取消發布… is. */
export const UNPUBLISHING_OFF: Readonly<Record<keyof typeof PUBLISHING_OFF, Message>> = {
  offline: publishingMessages.unpublishOffline,
  firstSync: publishingMessages.unpublishFirstSync,
  unsynced: publishingMessages.unpublishUnsynced,
  unsyncedInside: publishingMessages.unpublishUnsynced,
  underWay: publishingMessages.beingSent,
};

/** The reasons told as a sentence of their own, for storing a token too. */
export const REASONS: Readonly<Partial<Record<Why, Message>>> = {
  noToken: publishingMessages.noToken,
  anotherRepo: publishingMessages.anotherRepo,
  tokenRefused: publishingMessages.tokenRefused,
  noWriting: publishingMessages.noWriting,
  noRepo: publishingMessages.noRepo,
  noBranch: publishingMessages.noBranch,
  protected: publishingMessages.protected,
  busy: publishingMessages.busy,
  taken: publishingMessages.taken,
  changed: publishingMessages.changedElsewhere,
  outdated: publishingMessages.outdated,
  badPlace: publishingMessages.unpublishBadPlace,
  tooManyFiles: publishingMessages.unpublishTooMany,
  lastFiles: publishingMessages.unpublishLastFiles,
  noImages: publishingMessages.noImages,
  imagesFailed: publishingMessages.imagesFailed,
  obstacles: publishingMessages.obstacles,
  limited: publishingMessages.limited,
  unreachable: publishingMessages.unreachable,
  notSaved: publishingMessages.notSaved,
  notOnServer: publishingMessages.notOnServer,
};

/** What only the settings can mend. */
const IN_SETTINGS: ReadonlySet<Why> = new Set([
  "noToken",
  "anotherRepo",
  "tokenRefused",
  "noWriting",
  "noRepo",
  "noBranch",
  "protected",
]);

/** What the note at `path` is called, as notices say it. */
export const nameShown = (path: NotePath): string => withoutNoteExtension(nameOf(path));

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

/** Says in the one notice about publishing what the workflow tells of it. */
export const publishingNoticesIn = (
  notices: Notices,
  using: {
    readonly copyAddress: (url: string) => void;
    readonly openSettings: () => void;
  },
): ((news: PublishingNews) => void) => {
  const tell = (text: string, actions?: readonly NoticeAction[]) =>
    notices.show({ key: NOTICE, tone: "info", text, ...(actions && { actions }) });
  const close = (): NoticeAction => ({
    label: t(commonMessages.close),
    run: () => notices.dismiss(NOTICE),
  });
  const again = (tryAgain: () => void): NoticeAction => ({
    label: t(commonMessages.tryAgain),
    run: tryAgain,
  });

  /** Tells why it was not done, with a button to try again. */
  const notDone = (
    path: NotePath,
    { why, unfinished, occupied = [] }: NotPublished,
    isDown: boolean,
    tryAgain: (() => void) | undefined,
  ) => {
    const note = nameShown(path);
    if (why === "published") {
      tell(t(publishingMessages.already, { note }));
      return;
    }
    if (why === "notPublished") {
      tell(t(publishingMessages.notPublished, { note }));
      return;
    }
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
            actions: tryAgain === undefined ? [close()] : [again(tryAgain), close()],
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
            actions:
              tryAgain === undefined
                ? [close()]
                : [
                    ...(IN_SETTINGS.has(why)
                      ? [
                          {
                            label: t(publishingMessages.openSettings),
                            run: () => {
                              notices.dismiss(NOTICE);
                              using.openSettings();
                            },
                          },
                        ]
                      : []),
                    again(tryAgain),
                    close(),
                  ],
          }),
    });
  };

  const published = (
    path: NotePath,
    isUpdate: boolean,
    { url, earlier, unchanged, written }: PublishedBody,
  ) => {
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
      isWebAddress(url) ? articleActions(url, using.copyAddress) : undefined,
    );
  };

  const unpublished = (path: NotePath, { earlier, written }: PublishedBody) =>
    tell(
      sentences(
        t(publishingMessages[earlier ? "unpublishedEarlier" : "unpublished"], {
          note: nameShown(path),
        }),
        written ? undefined : t(publishingMessages.notCleared),
      ),
    );

  return (news) =>
    match(news, {
      Over: () => notices.dismiss(NOTICE),
      UnderWay: ({ path, doing }) =>
        notices.show({
          key: NOTICE,
          tone: "info",
          text: t(publishingMessages[doing], { note: nameShown(path) }),
          stays: true,
        }),
      Published: ({ path, isUpdate, outcome }) => published(path, isUpdate, outcome),
      Unpublished: ({ path, outcome }) => unpublished(path, outcome),
      NoteGone: () => tell(t(publishingMessages.gone)),
      CannotUpdate: () => tell(t(publishingMessages.cannotUpdate)),
      CannotAsk: ({ tryAgain }) =>
        tell(
          t(publishingMessages.cannotAsk),
          tryAgain === undefined ? [close()] : [again(tryAgain), close()],
        ),
      NotDone: ({ path, failed, isDown, tryAgain }) => notDone(path, failed, isDown, tryAgain),
      ToBeAsked: ({ path, changed, ask }) => {
        const note = nameShown(path);
        const [text, label] =
          changed === "article"
            ? [
                t(publishingMessages.changedMeanwhile, { note }),
                t(publishingMessages.chooseReplace),
              ]
            : [t(publishingMessages.unpublishAgain, { note }), t(publishingMessages.unpublishLook)];
        const actions = ask === undefined ? [close()] : [{ label, run: ask }, close()];
        notices.show({ key: NOTICE, tone: "warn", text, actions });
      },
    });
};
