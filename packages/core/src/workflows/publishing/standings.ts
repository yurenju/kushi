// How the site stands against the notes that are published (發布), as they are typed in.
import type { LinkedFiles } from "../../core/links/index.ts";
import { isSameRepo, type PublishingSettings } from "../../core/publishing/index.ts";
import type { Clock } from "../../core/saving/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import {
  type OtherTitle,
  publicationOf,
  type PublishedAt,
  publishedAt,
} from "../../editor/core/index.ts";
import type { ArticleBody } from "../../sync/publishing-http.ts";
import type { RemoteFiles } from "../../sync/remote-sync.ts";
import type { OpenNoteTexts } from "../open-files.ts";
import type { PublishingSettingsNow } from "./publish-flow.ts";

/** Where notes are published: null for one that is not. */
export type PublishedPlaces = ReadonlyMap<NotePath, PublishedAt | null>;

/**
 * Where each of the notes at `paths` that are open is published, null for one
 * that is not; a note not open, not made yet, or gone is left out. As they are in
 * the editor.
 */
export const publishedPlacesOf = (
  openNotes: OpenNoteTexts,
  paths: readonly NotePath[],
): PublishedPlaces =>
  new Map(
    paths.flatMap((path) => {
      const note = openNotes.get(path);
      return note?.isMade() === true && !note.isGone()
        ? [[path, publishedAt(note.text()) ?? null] as const]
        : [];
    }),
  );

/** Each note of `published` that is, with where. */
export const placesIn = (published: PublishedPlaces) =>
  [...published].flatMap(([path, at]) => (at === null ? [] : [{ path, to: at.to }]));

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

/** What was found out, by note and by where it was published then (`standingsOf`). */
export type StandingsFound = ReadonlyMap<string, ArticleStanding>;

/** Gives what git calls a file with this text in it: its blob's hash. */
export type GitBlobOf = (text: string) => Promise<string>;

/** How the site stands against the note at `path`, which says `text`; undefined where that is not known. */
const standingOf = async (of: {
  readonly path: NotePath;
  readonly text: string;
  readonly article: ArticleBody;
  readonly settings: PublishingSettings;
  readonly files: LinkedFiles;
  readonly hashOf: ReturnType<RemoteFiles["hashesNow"]>;
  readonly gitBlobOf: GitBlobOf;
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
  if ((await of.gitBlobOf(now.text)) !== sent.get(now.to)?.blob) {
    return { changed: true, otherTitle };
  }
  if (now.images.some(({ content }) => content === undefined)) return undefined;
  const changed =
    now.images.length + 1 !== sent.size ||
    now.images.some(({ to, content }) => sent.get(to)?.hash !== content?.hash);
  return { changed, otherTitle };
};

/**
 * Tells `found` how the site stands against the notes of `published`, open in
 * `openNotes`; one of which that is not known is left out. It is looked at now, and
 * a moment after the last key typed. Returns a function that stops it.
 */
export const watchStandings = (
  published: PublishedPlaces,
  using: {
    readonly remote: Pick<RemoteFiles, "hashesNow" | "subscribe">;
    /** What the server said last of each article, by its place. */
    readonly articles: ReadonlyMap<string, ArticleBody> | undefined;
    readonly settings: PublishingSettingsNow;
    readonly files: LinkedFiles | undefined;
    readonly openNotes: OpenNoteTexts;
    readonly clock: Clock;
    readonly gitBlobOf: GitBlobOf;
  },
  found: (standings: StandingsFound) => void,
): (() => void) => {
  const { remote, articles, settings, files, openNotes, clock, gitBlobOf } = using;
  const places = placesIn(published);
  const look = async (isOver: () => boolean) => {
    const next = new Map<string, ArticleStanding>();
    const hashOf = remote.hashesNow();
    for (const { path, to } of places) {
      const text = openNotes.get(path)?.text();
      const article = articles?.get(to);
      if (text === undefined || article === undefined) continue;
      if (files === undefined || settings.off !== undefined) continue;
      if (!isSameRepo(article.repo, settings.publishing.repo)) continue;
      const settled = { settings: settings.publishing, files, hashOf, gitBlobOf };
      const standing = await standingOf({ path, text, article, ...settled });
      if (standing !== undefined) next.set(keyOf(path, to), standing);
    }
    if (isOver()) return;
    found(next);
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
};

/** Of what was `found`, how the site stands against each note of `published`, where it is now. */
export const standingsOf = (
  published: PublishedPlaces,
  found: StandingsFound,
): ReadonlyMap<NotePath, ArticleStanding> =>
  new Map(
    placesIn(published).flatMap(({ path, to }) => {
      const standing = found.get(keyOf(path, to));
      return standing === undefined ? [] : [[path, standing] as const];
    }),
  );
