// Publishing (發布) over HTTP: what the server answers the app about the
// GitHub token (GitHub 金鑰) and a note to publish, and how the app reads
// it. No part of `ServerVault`: only the Kushi app may (ADR 0027).
import type { Day } from "../core/tasks/index.ts";
import type { NotePath } from "../core/vault/index.ts";
import { isRecord } from "../lib/record/index.ts";

const below = (vault: string, resource: string): string =>
  `/api/vaults/${encodeURIComponent(vault)}/${resource}`;

/** Below the server's origin. A server from before publishing answers 404 to each. */
export const publishingPaths = {
  /** GET: a `PublishingBody`, which with `note` says how that one stands too. */
  state: (vault: string, note?: NotePath): string =>
    below(vault, "publishing") + (note === undefined ? "" : `?path=${encodeURIComponent(note)}`),
  /** PUT a `TokenBody`: a `PublishingBody`. DELETE: nothing. */
  token: (vault: string): string => below(vault, "github-token"),
  /** POST a `PublishBody`: a `PublishedBody`. */
  publish: (vault: string, note: NotePath): string =>
    `${below(vault, "publish")}?path=${encodeURIComponent(note)}`,
};

/** What there is to know of the token: the repo it was checked with, never the token itself. */
export type StoredToken = {
  readonly repo: string;
  /** When it stops working, in ISO 8601, where GitHub said so. */
  readonly expires?: string;
};

export type PublishingBody = {
  readonly token: StoredToken | null;
  /** Whether a try to publish the note asked about may have worked, with nobody told. */
  readonly unfinished?: boolean;
};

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
  readonly day: Day;
  readonly name: string;
  readonly answers: Readonly<Record<string, string>>;
  readonly hash: string;
};

export type PublishedBody = {
  readonly url: string;
  /** It was published by an earlier try, whose answer was lost: as it was then, with nothing sent now. */
  readonly earlier: boolean;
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
  /** Whether an earlier try may have worked all the same: then the site is not known to be as it was. */
  readonly unfinished?: boolean;
};

export const parsePublishingBody = (raw: unknown): PublishingBody | undefined => {
  if (!isRecord(raw)) return undefined;
  const { token } = raw;
  const unfinished = raw["unfinished"] === true;
  if (token === null) return { token, unfinished };
  if (!isRecord(token) || typeof token["repo"] !== "string") return undefined;
  const { repo, expires } = token;
  return {
    token: { repo, ...(typeof expires === "string" ? { expires } : {}) },
    unfinished,
  };
};

export const parsePublishedBody = (raw: unknown): PublishedBody | undefined => {
  if (!isRecord(raw) || typeof raw["url"] !== "string") return undefined;
  return { url: raw["url"], earlier: raw["earlier"] === true, written: raw["written"] === true };
};

export const parsePublishingRefusal = (
  raw: unknown,
): { readonly problem: PublishingProblem; readonly unfinished: boolean } | undefined => {
  if (!isRecord(raw) || raw["error"] !== "not_published") return undefined;
  const problem = PUBLISHING_PROBLEMS.find((each) => each === raw["problem"]);
  return problem && { problem, unfinished: raw["unfinished"] === true };
};
