import { useEffect, useSyncExternalStore } from "react";
import { isSetUp, isSameRepo } from "@kushi/core/core/publishing/index.ts";
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import { type PublishedAt, publishedAt } from "@kushi/core/editor/core/index.ts";
import type { PublishingShown, PublishingSource } from "../../adapters/publishing-source.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { SettingsShown } from "../settings/vault-settings.ts";
import type { OpenNotes } from "../vault/open-notes.ts";

export type Publishing = { readonly source: PublishingSource; readonly shown: PublishingShown };

const nothingToHear = () => () => undefined;

/**
 * Publishing (發布) on the server `vault` is on, as last asked; undefined
 * where there is none, and nothing about it is to be shown.
 */
export const usePublishing = (vault: Vault): Publishing | undefined => {
  const source = remoteOf(vault)?.publishing;
  const shown = useSyncExternalStore(source?.subscribe ?? nothingToHear, () =>
    source?.getSnapshot(),
  );
  return source === undefined || shown === undefined ? undefined : { source, shown };
};

/** Asks the server of `vault` about publishing, once it can be reached. */
export const useReadPublishing = (vault: Vault, online: boolean): void => {
  const source = remoteOf(vault)?.publishing;
  useEffect(() => {
    if (online) void source?.read();
  }, [source, online]);
};

/** Whether all is set that publishing a note takes. */
export const isReady = (settings: SettingsShown, { token }: PublishingShown): boolean =>
  settings.off === undefined &&
  isSetUp(settings.publishing) &&
  token !== null &&
  token !== undefined &&
  isSameRepo(token.repo, settings.publishing.repo);

/**
 * Where each of the notes at `paths` that are open is published, null for one
 * that is not; a note not open, not made yet, or gone is left out. As they are in
 * the editor, and kept current.
 */
export const usePublishedAt = (
  openNotes: OpenNotes,
  paths: readonly NotePath[],
): ReadonlyMap<NotePath, PublishedAt | null> => {
  const read = () =>
    paths.flatMap((path) => {
      const note = openNotes.get(path);
      return note?.isMade() === true && !note.isGone()
        ? [[path, publishedAt(note.text()) ?? null] as const]
        : [];
    });
  // One string, so that typing draws nothing again.
  useSyncExternalStore(openNotes.subscribe, () => JSON.stringify(read()));
  return new Map(read());
};
