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

/** How long what is written may take to get to the server: a Local Copy syncs a moment after. */
const SENT_WITHIN_MS = 15_000;

/** Whether what is written in the files at `paths` is on the server, within that time. */
const areSent = (
  remote: RemoteStatus,
  paths: readonly NotePath[],
  clock: Clock,
): Promise<boolean> =>
  new Promise((resolve) => {
    const end = (sent: boolean) => {
      stopWaiting();
      unsubscribe();
      resolve(sent);
    };
    const check = () => {
      if (!paths.some(remote.waits)) end(true);
    };
    const stopWaiting = clock.after(SENT_WITHIN_MS, () => end(false));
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
  outdated: publishingMessages.outdated,
  noImages: publishingMessages.noImages,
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
