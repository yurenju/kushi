import type { AutosaveGroup, Clock } from "@kushi/core/core/saving/index.ts";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { type AsyncResult, err } from "@kushi/core/lib/result/index.ts";
import type { PublishBody, PublishedBody } from "@kushi/core/sync/publishing-http.ts";
import type { PublishingFailed, PublishingSource } from "../../adapters/publishing-source.ts";
import type { RemoteStatus } from "../../adapters/remote-vault.ts";
import type { OpenNotes } from "../vault/open-notes.ts";
import { publishingMessages } from "./publishing.messages.ts";

/** Why a note was not published: `notSaved` and `notOnServer`, nothing was asked of the server. */
type Why = PublishingFailed["why"] | "notSaved" | "notOnServer";
export type NotPublished = Omit<PublishingFailed, "why"> & { readonly why: Why };

/**
 * How long what is written may take to get to the server, while nothing is on
 * its way: a Local Copy syncs a moment after. A sync that goes on has as long
 * as it takes, as with a large photo.
 */
const SENT_WITHIN_MS = 15_000;

/** Whether what is written in the files at `paths` gets to the server, within that time. */
export const areSent = (
  remote: Pick<RemoteStatus, "waits" | "syncing" | "subscribe">,
  paths: readonly NotePath[],
  clock: Clock,
): Promise<boolean> =>
  new Promise((resolve) => {
    let stopWaiting = () => {};
    const end = (sent: boolean) => {
      stopWaiting();
      unsubscribe();
      resolve(sent);
    };
    const check = () => {
      if (!paths.some(remote.waits)) end(true);
    };
    const wait = () => {
      stopWaiting = clock.after(SENT_WITHIN_MS, () => (remote.syncing() ? wait() : end(false)));
    };
    wait();
    const unsubscribe = remote.subscribe(check);
    check();
  });

/**
 * Publishes the note at `path` as `body` says, once what is typed in it is
 * saved and on the server, as are its `images`: the server publishes what it
 * has. Other files may wait.
 */
export const publishNote = async (
  {
    path,
    body,
    images,
  }: {
    readonly path: NotePath;
    readonly body: PublishBody;
    readonly images: readonly NotePath[];
  },
  using: {
    readonly source: PublishingSource;
    readonly remote: RemoteStatus;
    readonly autosaves: AutosaveGroup;
    readonly openNotes: OpenNotes;
    readonly clock: Clock;
  },
): AsyncResult<PublishedBody, NotPublished> => {
  await using.autosaves.flush();
  if (using.openNotes.get(path)?.pending() === true) {
    return err({ why: "notSaved", unfinished: false });
  }
  if (!(await areSent(using.remote, [path, settingsPath, ...images], using.clock))) {
    return err({ why: "notOnServer", unfinished: false });
  }
  return using.source.publish(path, body);
};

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
  underWay: publishingMessages.updateUnderWay,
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
  noImages: publishingMessages.noImages,
  imagesFailed: publishingMessages.imagesFailed,
  obstacles: publishingMessages.obstacles,
  limited: publishingMessages.limited,
  unreachable: publishingMessages.unreachable,
  notSaved: publishingMessages.notSaved,
  notOnServer: publishingMessages.notOnServer,
};

/** What only the settings can mend. */
export const IN_SETTINGS: ReadonlySet<Why> = new Set([
  "noToken",
  "anotherRepo",
  "tokenRefused",
  "noWriting",
  "noRepo",
  "noBranch",
  "protected",
]);
