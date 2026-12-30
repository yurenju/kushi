import { useEffect, useState, useSyncExternalStore } from "react";
import type { LinkedFiles } from "@kushi/core/core/links/index.ts";
import { isSetUp, isSameRepo, type PublishingSettings } from "@kushi/core/core/publishing/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import {
  type OtherTitle,
  publicationOf,
  type PublishedAt,
  publishedAt,
} from "@kushi/core/editor/core/index.ts";
import type { ArticleBody } from "@kushi/core/sync/publishing-http.ts";
import type { PublishingShown, PublishingSource } from "../../adapters/publishing-source.ts";
import { type RemoteStatus, remoteOf } from "../../adapters/remote-vault.ts";
import { gitBlobOf } from "../../adapters/sha256.ts";
import { type SettingsShown, useVaultSettings } from "../settings/vault-settings.ts";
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

/** Each note of `published` that is, with where. */
const placesIn = (published: ReadonlyMap<NotePath, PublishedAt | null>) =>
  [...published].flatMap(([path, at]) => (at === null ? [] : [{ path, to: at.to }]));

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
  published: ReadonlyMap<NotePath, PublishedAt | null>,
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
  // One string, so that typing draws nothing again; and the same map as long as it is.
  const said = useSyncExternalStore(openNotes.subscribe, () => JSON.stringify(read()));
  const [last, setLast] = useState(() => ({ said, places: new Map(read()) }));
  if (last.said === said) return last.places;
  const next = { said, places: new Map(read()) };
  setLast(next);
  return next.places;
};

/** Stands for a note and where it is published: it is found out anew once either is another. */
const keyOf = (path: NotePath, to: string): string => JSON.stringify([path, to]);

/** How long a note is left alone before it is looked at whether the site has it as it is. */
const SETTLES_MS = 500;

/** How the site stands against a note that is published. */
export type ArticleStanding = {
  /** Whether what would be sent now is not what was sent last (有修改還沒更新). */
  readonly changed: boolean;
  /** The note's heading, where the title is another. */
  readonly otherTitle: OtherTitle | undefined;
};

/** How the site stands against the note at `path`, which says `text`; undefined where that is not known. */
const standingOf = async (of: {
  readonly path: NotePath;
  readonly text: string;
  readonly article: ArticleBody;
  readonly settings: PublishingSettings;
  readonly files: LinkedFiles;
  readonly hashOf: ReturnType<RemoteStatus["hashesNow"]>;
}): Promise<ArticleStanding | undefined> => {
  const { path, text, article, files, settings } = of;
  if (article.files === undefined) return undefined;
  const sent = new Map(article.files.map((file) => [file.path, file]));
  const now = publicationOf({
    ...{ path, text, article, files, settings },
    ...{ day: "", name: "", answers: new Map() },
    content: (image) => {
      const hash = of.hashOf(image);
      return hash === undefined ? undefined : { hash, size: 0 };
    },
  });
  const { otherTitle } = now;
  if ((await gitBlobOf(now.text)) !== sent.get(now.to)?.blob) return { changed: true, otherTitle };
  if (now.images.some(({ content }) => content === undefined)) return undefined;
  const changed =
    now.images.length + 1 !== sent.size ||
    now.images.some(({ to, content }) => sent.get(to)?.hash !== content?.hash);
  return { changed, otherTitle };
};

/**
 * How the site stands against the notes of `published`, open in
 * `openNotes`; one of which that is not known is left out, as all are offline. It is looked at a moment after the last key typed.
 */
export const useArticleStandings = (
  vault: Vault,
  published: ReadonlyMap<NotePath, PublishedAt | null>,
  using: { readonly openNotes: OpenNotes; readonly clock: Clock },
): ReadonlyMap<NotePath, ArticleStanding> => {
  const { openNotes, clock } = using;
  const remote = remoteOf(vault);
  const articles = usePublishing(vault)?.shown.articles;
  const settings = useVaultSettings();
  const shown = useSyncExternalStore(settings.subscribe, settings.getSnapshot);
  const { files: listed, subscribe } = useMainNoteTitles();
  const files = useSyncExternalStore(subscribe, listed);
  const [found, setFound] = useState<ReadonlyMap<string, ArticleStanding>>(new Map());

  const isAny = placesIn(published).length > 0;
  useEffect(() => {
    if (isAny) void settings.read();
  }, [settings, isAny]);

  useEffect(() => {
    const places = placesIn(published);
    if (places.length === 0 || remote === undefined) return undefined;
    const look = async (isOver: () => boolean) => {
      const next = new Map<string, ArticleStanding>();
      const hashOf = remote.hashesNow();
      for (const { path, to } of places) {
        const text = openNotes.get(path)?.text();
        const article = articles?.get(to);
        if (text === undefined || article === undefined) continue;
        if (files === undefined || shown.off !== undefined) continue;
        if (!isSameRepo(article.repo, shown.publishing.repo)) continue;
        const settled = { settings: shown.publishing, files, hashOf };
        const standing = await standingOf({ path, text, article, ...settled });
        if (standing !== undefined) next.set(keyOf(path, to), standing);
      }
      if (isOver()) return;
      setFound((last) => (JSON.stringify([...last]) === JSON.stringify([...next]) ? last : next));
    };
    let turn = 0;
    let cancel = () => {};
    const lookNow = () => {
      turn += 1;
      const mine = turn;
      void look(() => mine !== turn);
    };
    const soon = () => {
      cancel();
      cancel = clock.after(SETTLES_MS, lookNow);
    };
    lookNow();
    const stops = [openNotes.subscribe(soon), remote.subscribe(soon)];
    return () => {
      turn += 1;
      cancel();
      for (const stop of stops) stop();
    };
  }, [published, articles, shown, files, openNotes, clock, remote]);

  if (remote?.online() !== true) return new Map();
  return new Map(
    placesIn(published).flatMap(({ path, to }) => {
      const standing = found.get(keyOf(path, to));
      return standing === undefined ? [] : [[path, standing] as const];
    }),
  );
};
