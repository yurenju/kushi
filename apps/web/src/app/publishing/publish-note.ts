import type { AutosaveGroup, Clock } from "@kushi/core/core/saving/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { type AsyncResult, err } from "@kushi/core/lib/result/index.ts";
import type { PublishBody, PublishedBody } from "@kushi/core/sync/publishing-http.ts";
import type { PublishingFailed, PublishingSource } from "../../adapters/publishing-source.ts";
import type { RemoteStatus } from "../../adapters/remote-vault.ts";
import type { OpenNotes } from "../vault/open-notes.ts";
import { publishingMessages } from "./publishing.messages.ts";

/** Why a note was not published: `notSaved` and `notOnServer`, nothing was asked of the server. */
export type NotPublished = PublishingFailed | "notSaved" | "notOnServer";

/** How long what is written may take to get to the server: a Local Copy syncs a moment after. */
const SENT_WITHIN_MS = 15_000;

/** Whether all that is written is on the server, within that time. */
const allSent = (remote: RemoteStatus, clock: Clock): Promise<boolean> =>
  new Promise((resolve) => {
    const end = (sent: boolean) => {
      stopWaiting();
      unsubscribe();
      resolve(sent);
    };
    const check = () => {
      if (remote.pending() === 0) end(true);
    };
    const stopWaiting = clock.after(SENT_WITHIN_MS, () => end(false));
    const unsubscribe = remote.subscribe(check);
    check();
  });

/**
 * Publishes the note at `path` as `body` says, once what is typed in it is
 * saved and on the server, which publishes what it has.
 */
export const publishNote = async (
  { path, body }: { readonly path: NotePath; readonly body: PublishBody },
  using: {
    readonly source: PublishingSource;
    readonly remote: RemoteStatus;
    readonly autosaves: AutosaveGroup;
    readonly openNotes: OpenNotes;
    readonly clock: Clock;
  },
): AsyncResult<PublishedBody, NotPublished> => {
  await using.autosaves.flush();
  if (using.openNotes.get(path)?.pending() === true) return err("notSaved");
  if (!(await allSent(using.remote, using.clock))) return err("notOnServer");
  return using.source.publish(path, body);
};

/** The reasons told as a sentence of their own, for storing a token too. */
export const REASONS: Readonly<Partial<Record<NotPublished, Message>>> = {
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
  obstacles: publishingMessages.obstacles,
  limited: publishingMessages.limited,
  unreachable: publishingMessages.unreachable,
  notSaved: publishingMessages.notSaved,
  notOnServer: publishingMessages.notOnServer,
};

/** What only the settings can mend. */
export const IN_SETTINGS: ReadonlySet<NotPublished> = new Set([
  "noToken",
  "anotherRepo",
  "tokenRefused",
  "noWriting",
  "noRepo",
  "noBranch",
  "protected",
]);
