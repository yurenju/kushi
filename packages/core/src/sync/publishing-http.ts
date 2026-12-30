// Publishing (發布) over HTTP: what the server answers the app about the
// GitHub token (GitHub 金鑰) and a note to publish, and how the app reads
// it. No part of `ServerVault`: only the Kushi app may (ADR 0027).
import type { ChangedElsewhere, PublishedFile, Removal } from "../core/publishing/index.ts";
import type { Day } from "../core/tasks/index.ts";
import { type NotePath, parseNotePath } from "../core/vault/index.ts";
import { isRecord } from "../lib/record/index.ts";

const below = (vault: string, resource: string): string =>
  `/api/vaults/${encodeURIComponent(vault)}/${resource}`;

/** Below the server's origin. A server from before publishing answers 404 to each. */
export const publishingPaths = {
  /** GET: a `PublishingBody`, which with `note` says how that one stands too. */
  state: (vault: string, note?: NotePath): string =>
    below(vault, "publishing") + (note === undefined ? "" : `?path=${encodeURIComponent(note)}`),
  /** GET: a `PublishedInsideBody`, of the notes at or below `path`. */
  inside: (vault: string, path: NotePath): string =>
    `${below(vault, "publishing")}?path=${encodeURIComponent(path)}&inside=true`,
  /** PUT a `TokenBody`: a `PublishingBody`. DELETE: nothing. */
  token: (vault: string): string => below(vault, "github-token"),
  /** POST a `PublishBody`: a `PublishedBody`. */
  publish: (vault: string, note: NotePath): string =>
    `${below(vault, "publish")}?path=${encodeURIComponent(note)}`,
  /** POST an `UnpublishBody`: a `PublishedBody`. */
  unpublish: (vault: string, note: NotePath): string =>
    `${below(vault, "unpublish")}?path=${encodeURIComponent(note)}`,
};

/** What there is to know of the token: the repo it was checked with, never the token itself. */
export type StoredToken = {
  readonly repo: string;
  /** When it stops working, in ISO 8601, where GitHub said so. */
  readonly expires?: string;
};

/** What the server knows of a published article (`PublishedArticle`), and which one that is. */
export type ArticleBody = {
  readonly repo: string;
  /** Where the note asked about says it is, on the server. */
  readonly to: string;
  /** Left out when it is not known what was last sent. */
  readonly files?: readonly PublishedFile[];
  readonly day?: Day;
  readonly name?: string;
};

export type PublishingBody = {
  readonly token: StoredToken | null;
  /** Whether it can update (更新) what is published: not one from before that. */
  readonly updates?: boolean;
  /** Whether it can take that down (取消發布). */
  readonly unpublishes?: boolean;
  /** Of the note asked about, where it is published. */
  readonly article?: ArticleBody;
  /** Whether a try to publish the note asked about may have worked, with nobody told. */
  readonly unfinished?: boolean;
};

/** The notes that say they are published. A server from before it was asked this leaves it out. */
export type PublishedInsideBody = { readonly published: readonly NotePath[] };

export type TokenBody = {
  readonly repo: string;
  readonly branch: string;
  readonly token: string;
};

/**
 * A note to publish as the person saw it: `hash` is that of its
 * `Publication`. An earlier try that worked is completed first, whatever is
 * sent; with no `hash`, nothing but that is done.
 */
export type PublishBody = {
  /**
   * To update (更新) the article it is already; `day` and `name` are not looked at
   * then. `overwrite` is the `state` of what changed elsewhere that the person agreed to write over.
   */
  readonly update?: { readonly overwrite?: string };
  readonly day: Day;
  readonly name: string;
  readonly answers: Readonly<Record<string, string>>;
  readonly hash: string;
};

/**
 * A note whose article to take down (取消發布): `agreed` is the `state` of the
 * folder that the person agreed to lose. Without it nothing is done but to
 * complete an earlier try, and `confirm` tells what would go.
 */
export type UnpublishBody = { readonly agreed?: string };

export type PublishedBody = {
  readonly url: string;
  /** The article was taken down, not published: where it was in the repo. */
  readonly unpublished?: string;
  /** It was published by an earlier try, whose answer was lost: as it was then, with nothing sent now. */
  readonly earlier: boolean;
  /** The repo had all of it already, so nothing was sent. */
  readonly unchanged?: boolean;
  /** Whether the note got its properties: not when it was deleted meanwhile, say. */
  readonly written: boolean;
};

/**
 * Why nothing was published, or a token not stored:
 *
 * - of the token: `noToken` is there, or it is for `anotherRepo`; GitHub
 *   takes it no more (`tokenRefused`), or not for writing (`noWriting`).
 * - of the repo: `noRepo`, or none the token may see; `noBranch`;
 *   `protected`, the branch takes no commits like this; `busy`, others kept
 *   adding to it; `taken`, something is where the article goes.
 * - of an article to update: it was `changed` elsewhere, or it is not known
 *   whether it was, which the person is to agree to; or a file that is not Kushi's is
 *   where it or an image goes (`occupied`).
 * - of one to take down: the person is to agree to what goes first (`confirm`);
 *   the note is `notPublished`, or in a `badPlace` for an article; or its folder has files of
 *   `otherArticles`, or too many to look through (`tooManyFiles`); or the repo has no
 *   others, and GitHub does not take one without files (`lastFiles`).
 * - of the note: another request publishes it now (`underWay`); `outdated`, it,
 *   its images or the settings are not as shown; `noImages`, the server lacks
 *   one of its images, or cannot read them just now (`imagesFailed`); it is `published` already; or it cannot be sent as it is (`obstacles`).
 * - of GitHub: `limited`, too much was asked of it; `unreachable`; or
 *   `unsure`, it did not say whether it took the commit, and may yet take it.
 */
export const PUBLISHING_PROBLEMS = [
  "underWay",
  "noToken",
  "anotherRepo",
  "tokenRefused",
  "noWriting",
  "noRepo",
  "noBranch",
  "protected",
  "busy",
  "taken",
  "changed",
  "occupied",
  "confirm",
  "notPublished",
  "badPlace",
  "otherArticles",
  "tooManyFiles",
  "lastFiles",
  "outdated",
  "noImages",
  "imagesFailed",
  "published",
  "obstacles",
  "limited",
  "unreachable",
  "unsure",
] as const;
export type PublishingProblem = (typeof PUBLISHING_PROBLEMS)[number];

/** The body of every refusal but those of the API as a whole. */
export type PublishingRefusal = {
  readonly error: "not_published";
  readonly problem: PublishingProblem;
  /** What it is about, for `changed` and for `confirm`; for `occupied` and `otherArticles`, the files. */
  readonly changed?: ChangedElsewhere;
  readonly removal?: Removal;
  readonly occupied?: readonly string[];
  /** Whether an earlier try may have worked all the same: then the site is not known to be as it was. */
  readonly unfinished?: boolean;
};

const textsIn = (raw: unknown): readonly string[] =>
  Array.isArray(raw) ? raw.filter((each) => typeof each === "string") : [];

const parseArticle = (raw: unknown): ArticleBody | undefined => {
  if (!isRecord(raw)) return undefined;
  const { repo, to, files, day, name } = raw;
  if (typeof repo !== "string" || typeof to !== "string") return undefined;
  const parsed = (Array.isArray(files) ? files : []).filter(isRecord).flatMap((file) => {
    const { path, blob, hash } = file;
    return typeof path === "string" && typeof blob === "string"
      ? [{ path, blob, ...(typeof hash === "string" ? { hash } : {}) }]
      : [];
  });
  return {
    repo,
    to,
    ...(Array.isArray(files) ? { files: parsed } : {}),
    ...(typeof day === "string" ? { day } : {}),
    ...(typeof name === "string" ? { name } : {}),
  };
};

export const parsePublishingBody = (raw: unknown): PublishingBody | undefined => {
  if (!isRecord(raw)) return undefined;
  const { token } = raw;
  const article = parseArticle(raw["article"]);
  const more = {
    unfinished: raw["unfinished"] === true,
    updates: raw["updates"] === true,
    unpublishes: raw["unpublishes"] === true,
    ...(article === undefined ? {} : { article }),
  };
  if (token === null) return { token, ...more };
  if (!isRecord(token) || typeof token["repo"] !== "string") return undefined;
  const { repo, expires } = token;
  return {
    token: { repo, ...(typeof expires === "string" ? { expires } : {}) },
    ...more,
  };
};

/** Undefined from a server that does not know what it was asked. */
export const parsePublishedInside = (raw: unknown): PublishedInsideBody | undefined =>
  isRecord(raw) && Array.isArray(raw["published"])
    ? {
        published: textsIn(raw["published"]).flatMap((path) => {
          const parsed = parseNotePath(path);
          return parsed._tag === "Ok" ? [parsed.value] : [];
        }),
      }
    : undefined;

export const parsePublishedBody = (raw: unknown): PublishedBody | undefined => {
  if (!isRecord(raw) || typeof raw["url"] !== "string") return undefined;
  const is = (key: string) => raw[key] === true;
  return {
    url: raw["url"],
    earlier: is("earlier"),
    written: is("written"),
    ...(is("unchanged") ? { unchanged: true } : {}),
    ...(typeof raw["unpublished"] === "string" ? { unpublished: raw["unpublished"] } : {}),
  };
};

const parseChanged = (raw: unknown): ChangedElsewhere | undefined =>
  isRecord(raw) && typeof raw["state"] === "string"
    ? {
        paths: textsIn(raw["paths"]),
        gone: raw["gone"] === true,
        known: raw["known"] === true,
        state: raw["state"],
      }
    : undefined;

const parseRemoval = (raw: unknown): Removal | undefined =>
  isRecord(raw) &&
  typeof raw["folder"] === "string" &&
  typeof raw["count"] === "number" &&
  typeof raw["state"] === "string"
    ? {
        folder: raw["folder"],
        count: raw["count"],
        others: textsIn(raw["others"]),
        known: raw["known"] === true,
        state: raw["state"],
      }
    : undefined;

export const parsePublishingRefusal = (
  raw: unknown,
): (Omit<PublishingRefusal, "error"> & { readonly unfinished: boolean }) | undefined => {
  if (!isRecord(raw) || raw["error"] !== "not_published") return undefined;
  const problem = PUBLISHING_PROBLEMS.find((each) => each === raw["problem"]);
  const changed = parseChanged(raw["changed"]);
  const removal = parseRemoval(raw["removal"]);
  return (
    problem && {
      problem,
      unfinished: raw["unfinished"] === true,
      ...(changed === undefined ? {} : { changed }),
      ...(removal === undefined ? {} : { removal }),
      ...(raw["occupied"] === undefined ? {} : { occupied: textsIn(raw["occupied"]) }),
    }
  );
};
