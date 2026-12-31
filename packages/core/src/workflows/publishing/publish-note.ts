import type { AutosaveGroup, Clock } from "../../core/saving/index.ts";
import { settingsPath } from "../../core/settings/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import { type AsyncResult, err } from "../../lib/result/index.ts";
import type { PublishingFailed } from "../../sync/publisher.ts";
import type { PublishedBody } from "../../sync/publishing-http.ts";
import type { RemoteFiles } from "../../sync/remote-sync.ts";
import type { OpenNoteTexts } from "../open-files.ts";

/** Why a note was not published, updated or taken down: `notSaved` and `notOnServer`, nothing was asked of the server. */
export type Why = PublishingFailed["why"] | "notSaved" | "notOnServer";
export type NotPublished = Omit<PublishingFailed, "why"> & { readonly why: Why };

/**
 * How long what is written may take to get to the server, while nothing is on
 * its way: a Local Copy syncs a moment after. A sync that goes on has as long
 * as it takes, as with a large photo.
 */
const SENT_WITHIN_MS = 15_000;

/** Whether what is written in the files at `paths` gets to the server, within that time. */
export const areSent = (
  remote: Pick<RemoteFiles, "waits" | "syncing" | "subscribe">,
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
 * Has the server publish the note at `path`, or take its article down, as
 * `act` asks it to, once what is typed in it is
 * saved and on the server, as are its `images`: the server goes by what it
 * has. Other files may wait.
 */
export const onceSent = async (
  { path, images = [] }: { readonly path: NotePath; readonly images?: readonly NotePath[] },
  act: () => AsyncResult<PublishedBody, PublishingFailed>,
  using: {
    readonly remote: RemoteFiles;
    readonly autosaves: AutosaveGroup;
    readonly openNotes: OpenNoteTexts;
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
  return act();
};
