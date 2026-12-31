import { useEffect, useState, useSyncExternalStore } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import type { PublishingShown } from "@kushi/core/sync/publisher.ts";
import {
  type ArticleStanding,
  placesIn,
  type PublishedPlaces,
  publishedPlacesOf,
  type StandingsFound,
  standingsOf,
  watchStandings,
} from "@kushi/core/workflows/publishing/standings.ts";
import type { PublishingSource } from "../../adapters/publishing-source.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { gitBlobOf } from "../../adapters/sha256.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useMainNoteTitles } from "../tasks/main-note-titles.ts";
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

/** Within how long the browser tells twice of one coming back, by the focus and by what is seen. */
const SAME_RETURN_MS = 1000;

/**
 * Asks the server of `vault` about publishing, once it can be reached, and
 * about the article of each of `published`: again when the person comes back to
 * Kushi, as another device may have updated it.
 */
export const useReadPublishing = (
  vault: Vault,
  online: boolean,
  published: PublishedPlaces,
): void => {
  const source = remoteOf(vault)?.publishing;
  useEffect(() => {
    if (online) void source?.read();
  }, [source, online]);
  useEffect(() => {
    const places = placesIn(published);
    if (source === undefined || !online || places.length === 0) return undefined;
    const readAll = () => {
      for (const { path } of places) void source.read(path);
    };
    let last = Number.NEGATIVE_INFINITY;
    const readAgain = ({ timeStamp }: Event) => {
      if (document.visibilityState !== "visible" || timeStamp - last < SAME_RETURN_MS) return;
      last = timeStamp;
      readAll();
    };
    readAll();
    window.addEventListener("focus", readAgain);
    document.addEventListener("visibilitychange", readAgain);
    return () => {
      window.removeEventListener("focus", readAgain);
      document.removeEventListener("visibilitychange", readAgain);
    };
  }, [source, online, published]);
};

/**
 * Where each of the notes at `paths` that are open is published, null for one
 * that is not; a note not open, not made yet, or gone is left out. As they are in
 * the editor, and kept current.
 */
export const usePublishedAt = (
  openNotes: OpenNotes,
  paths: readonly NotePath[],
): PublishedPlaces => {
  const read = () => publishedPlacesOf(openNotes, paths);
  // One string, so that typing draws nothing again; and the same map as long as it is.
  const said = useSyncExternalStore(openNotes.subscribe, () => JSON.stringify([...read()]));
  const [last, setLast] = useState(() => ({ said, places: read() }));
  if (last.said === said) return last.places;
  const next = { said, places: read() };
  setLast(next);
  return next.places;
};

/**
 * How the site stands against the notes of `published`, open in
 * `openNotes`; one of which that is not known is left out, as all are offline. It is looked at a moment after the last key typed.
 */
export const useArticleStandings = (
  vault: Vault,
  published: PublishedPlaces,
  using: { readonly openNotes: OpenNotes; readonly clock: Clock },
): ReadonlyMap<NotePath, ArticleStanding> => {
  const { openNotes, clock } = using;
  const remote = remoteOf(vault);
  const articles = usePublishing(vault)?.shown.articles;
  const settings = useVaultSettings();
  const shown = useSyncExternalStore(settings.subscribe, settings.getSnapshot);
  const { files: listed, subscribe } = useMainNoteTitles();
  const files = useSyncExternalStore(subscribe, listed);
  const [found, setFound] = useState<StandingsFound>(new Map());

  const isAny = placesIn(published).length > 0;
  useEffect(() => {
    if (isAny) void settings.read();
  }, [settings, isAny]);

  useEffect(() => {
    if (placesIn(published).length === 0 || remote === undefined) return undefined;
    return watchStandings(
      published,
      { ...{ remote, articles, settings: shown, files, openNotes, clock }, gitBlobOf },
      (next) =>
        setFound((last) => (JSON.stringify([...last]) === JSON.stringify([...next]) ? last : next)),
    );
  }, [published, articles, shown, files, openNotes, clock, remote]);

  if (remote?.online() !== true) return new Map();
  return standingsOf(published, found);
};
