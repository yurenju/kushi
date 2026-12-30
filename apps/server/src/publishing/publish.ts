// Publishing (發布) a note, and updating (更新) one that is: putting its article and
// images into the repo as one commit, and its properties into the note (ADR 0027). The vault keeps what a commit
// was for before any branch has it, so that a try whose end nobody heard is
// completed by the next one, not made twice.
import { env } from "cloudflare:workers";
import { isSameRepo, repoChanges } from "@kushi/core/core/publishing/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { ArticleImage, Publication, PublishedArticle } from "@kushi/core/editor/core/index.ts";
import {
  type AsyncResult,
  err,
  fail,
  fromPromise,
  gen,
  mapError,
  ok,
} from "@kushi/core/lib/result/index.ts";
import type {
  ArticleBody,
  PublishBody,
  PublishedBody,
  PublishingProblem,
} from "@kushi/core/sync/publishing-http.ts";
import type { VaultObject } from "../vault/vault-object.ts";
import { gitBlobIn, gitBlobOf } from "./git-blob.ts";
import { type GitHubBranch, gitHubBranch, GitHubSaysNo } from "./github.ts";
import { type Attempt, isTokenFor, type NewAttempt } from "./store.ts";

/** How often a commit is made anew because others added to the branch meanwhile. */
const TRIES = 4;

/** Why the note was not published now; `unfinished`, an earlier try may still have done it. */
export class NotPublished {
  readonly _tag = "NotPublished";
  constructor(
    readonly problem: PublishingProblem,
    readonly unfinished: boolean,
    readonly about?: GitHubSaysNo["about"],
  ) {}
}

const no = (problem: PublishingProblem, about?: GitHubSaysNo["about"]) =>
  fail(new GitHubSaysNo(problem, about));

const isPublished = ({ obstacles }: Publication): boolean =>
  obstacles.some(({ _tag }) => _tag === "AlreadyPublished");

type Vault = DurableObjectStub<VaultObject>;
type Published = AsyncResult<PublishedBody, GitHubSaysNo>;

/** Whether the branch has what `attempt` was to put there, or had it and went on. */
const landed = (github: GitHubBranch, attempt: Attempt): AsyncResult<boolean, GitHubSaysNo> =>
  gen(async function* () {
    const head = yield* await github.head();
    const { removed = [] } = attempt;
    // Not there, or not any more: the note is not published.
    if (
      attempt.touched === undefined &&
      (yield* await github.blobAt(head, attempt.to)) === undefined
    ) {
      return false;
    }
    let isAllThere = true;
    for (const { path, blob } of attempt.files) {
      isAllThere &&= (yield* await github.blobAt(head, path)) === blob;
    }
    for (const path of removed) {
      isAllThere &&= (yield* await github.blobAt(head, path)) === undefined;
    }
    // Someone changed it since, or it is another's.
    return (
      isAllThere || (yield* await github.hasCommit(attempt.commit, attempt.touched ?? attempt.to))
    );
  });

/**
 * Publishes the note at `path` of `vault` as `body` says: what the vault has,
 * if that is what the person saw. `actor` is who does. One at a time: another
 * device's request meanwhile is told so.
 */
export const publish = async (
  vault: Vault,
  path: NotePath,
  body: PublishBody,
  actor: string,
): AsyncResult<PublishedBody, NotPublished> => {
  const claim = await vault.claimPublishing(path);
  if (claim === undefined) return err(new NotPublished("underWay", true));
  const published = publishClaimed(vault, claim, path, body, actor);
  const release = () => vault.releasePublishing(claim, path);
  // After a defect too: the next try is not to wait for the claim to end.
  const unfinished = await published.then(release, release);
  return mapError(
    await published,
    ({ problem, about }) => new NotPublished(problem, unfinished, about),
  );
};

const publishClaimed = (
  vault: Vault,
  claim: string,
  path: NotePath,
  body: PublishBody,
  actor: string,
): Published =>
  gen(async function* () {
    const known = await vault.toPublish(path, body);
    if (known === undefined) return yield* no("outdated");
    if (known === "imagesFailed") return yield* no(known);
    const { publication, repo, branch, token, attempts, article } = known;
    if (token === undefined) return yield* no("noToken");
    if (!isTokenFor(token, repo)) return yield* no("anotherRepo");

    for (const attempt of attempts) {
      if (!isSameRepo(attempt.repo, repo)) continue;
      const there = yield* await landed(gitHubBranch(token.token, repo, attempt.branch), attempt);
      if (there) {
        const written = await vault.finishPublishing(attempt, actor);
        if (attempt.note === path) return { url: attempt.url, earlier: true, written };
        // Of a copy, or the note this is one of: what was sent is known now, and this comes after it.
        if (attempt.files.length > 0) {
          return yield* await publishClaimed(vault, claim, path, body, actor);
        }
        continue;
      }
      if (attempt.mayLand) return yield* no("unsure");
      await vault.forgetPublishing(attempt.commit);
    }

    const { to, url, changes, obstacles, hash } = publication;
    if (isPublished(publication)) return yield* no("published");
    // It is not published any more.
    if (body.update !== undefined && article === undefined) return yield* no("outdated");
    // The app saw every image, so one missing here is gone since, or never got here.
    if (obstacles.some(({ _tag }) => _tag === "MissingImages")) return yield* no("noImages");
    if (hash !== body.hash) return yield* no("outdated");
    if (obstacles.length > 0) return yield* no("obstacles");
    const first = article === undefined ? { day: body.day, name: body.name } : {};
    const { attempt, unchanged } = yield* await commitTo(
      gitHubBranch(token.token, repo, branch),
      { repo, branch, to, url, changes, ...first },
      {
        text: publication.text,
        images: publication.images,
        blobs: new Map(known.blobs),
        article,
        agreed: body.update?.overwrite,
        message:
          article === undefined
            ? `Publish ${body.name}`
            : `Update ${publication.name ?? "an article"}`,
      },
      {
        renew: () => vault.renewPublishing(claim),
        begin: (made) => vault.beginPublishing(claim, path, body, made),
        forget: (commit) => vault.forgetPublishing(commit),
      },
    );
    const written = await vault.finishPublishing(attempt, actor);
    return { url, earlier: false, written, ...(unchanged ? { unchanged } : {}) };
  });

/** What is sent: the article's text and its images, and what the commit says. */
type Sent = {
  readonly text: string;
  readonly images: readonly ArticleImage[];
  /** The hashes git has of images, by their own; those worked out are added. */
  readonly blobs: Map<string, string>;
  /** What is known of the article there is; undefined for the first time. */
  readonly article: PublishedArticle | undefined;
  /** The state of what changed elsewhere that the person agreed to write over. */
  readonly agreed: string | undefined;
  readonly message: string;
};

/** The image with this content, to be read. */
const storedImage = (hash: string): AsyncResult<R2ObjectBody, GitHubSaysNo> =>
  gen(async function* () {
    const stored = yield* await fromPromise(
      () => env.ATTACHMENTS.get(hash),
      () => new GitHubSaysNo("imagesFailed"),
    );
    return stored ?? (yield* no("noImages"));
  });

/** What git calls the image with the content `hash`, which is read for that. */
const imageBlob = (hash: string): AsyncResult<string, GitHubSaysNo> =>
  gen(async function* () {
    const stored = yield* await storedImage(hash);
    return yield* await fromPromise(
      () => gitBlobIn(stored),
      () => new GitHubSaysNo("imagesFailed"),
    );
  });

/**
 * Has the branch take one more commit, with the article and its images as
 * they are now, and those it had and has no more gone; what it was for is
 * given back. `unchanged`, and no commit, where the branch has all of it.
 */
const commitTo = (
  github: GitHubBranch,
  about: Omit<NewAttempt, "commit" | "files" | "touched" | "removed">,
  { text, images, blobs, article, agreed, message }: Sent,
  attempts: {
    /** Keeps the note for this request for as long again; false when another may have it. */
    readonly renew: () => Promise<boolean>;
    /** Right before the branch is to take it: keeps it, or says why it is not to be any more. */
    readonly begin: (attempt: NewAttempt) => Promise<PublishingProblem | undefined>;
    readonly forget: (commit: string) => Promise<void>;
  },
): AsyncResult<{ readonly attempt: NewAttempt; readonly unchanged: boolean }, GitHubSaysNo> =>
  gen(async function* () {
    const { to } = about;
    let textBlob = await gitBlobOf(text);
    /** The files that have a blob in the repo by now. */
    const uploaded = new Set<string>();
    const hashOf = ({ content }: ArticleImage) => content?.hash ?? "";
    for (let tries = 0; tries < TRIES; tries += 1) {
      const head = yield* await github.head();
      const there = new Map<string, string | undefined>();
      for (const { path } of [{ path: to }, ...(article?.files ?? [])]) {
        there.set(path, yield* await github.blobAt(head, path));
      }
      for (const image of images) {
        const now = there.get(image.to) ?? (yield* await github.blobAt(head, image.to));
        there.set(image.to, now);
        // Only where there is a file to compare it with is it worth reading.
        if (now === undefined || now === "" || blobs.has(hashOf(image))) continue;
        blobs.set(hashOf(image), yield* await imageBlob(hashOf(image)));
        if (!(await attempts.renew())) return yield* no("underWay");
      }
      const changes = repoChanges({
        files: [
          { path: to, blob: textBlob },
          ...images.map((image) => ({ path: image.to, blob: blobs.get(hashOf(image)) })),
        ],
        last: article,
        there: (path) => there.get(path),
        agreed,
      });
      if (changes._tag === "Occupied") {
        if (article === undefined) return yield* no("taken");
        return yield* no("occupied", { occupied: changes.paths });
      }
      if (changes._tag === "ChangedElsewhere") {
        return yield* no("changed", { changed: changes.about });
      }
      const { write, remove } = changes;
      if (write.includes(to) && !uploaded.has(to)) {
        textBlob = yield* await github.writeBlob(text);
        uploaded.add(to);
      }
      // One after the other, so that no more than a piece of one is ever here.
      for (const image of images) {
        if (!write.includes(image.to) || uploaded.has(image.to)) continue;
        const stored = yield* await storedImage(hashOf(image));
        blobs.set(hashOf(image), yield* await github.writeImage(stored.body, stored.size));
        uploaded.add(image.to);
        // Together they may take longer than a note stays claimed.
        if (!(await attempts.renew())) return yield* no("underWay");
      }
      const files = [
        { path: to, blob: textBlob },
        ...images.map((image) => ({
          path: image.to,
          blob: blobs.get(hashOf(image)) ?? "",
          hash: hashOf(image),
        })),
      ];
      const unchanged = write.length + remove.length === 0;
      const commit = unchanged
        ? // No commit of its own: this one has it.
          `${head.commit} ${to}`
        : yield* await github.commit(
            head,
            [
              ...files.filter(({ path }) => write.includes(path)),
              ...remove.map((path) => ({ path, blob: null })),
            ],
            message,
          );
      const touched = article === undefined ? undefined : (write[0] ?? remove[0]);
      const attempt = { ...about, commit, files, touched, removed: remove };
      const refused = await attempts.begin(attempt);
      if (refused !== undefined) return yield* no(refused);
      if (unchanged) return { attempt, unchanged };
      const advanced = await github.advance(head, commit);
      if (advanced._tag === "Ok" && advanced.value === "done") return { attempt, unchanged };
      const isUnsure = advanced._tag === "Err" && advanced.error.problem === "unsure";
      if (!isUnsure) await attempts.forget(commit);
      yield* advanced;
    }
    return yield* no("busy");
  });

/**
 * What is known of the article the note at `note` is published as;
 * undefined when it is not, and `unknown` when that cannot be told now. An image sent before Kushi kept
 * what git calls it is read once, to know it again.
 */
export const articleOf = async (
  vault: Vault,
  note: NotePath,
): Promise<ArticleBody | "unknown" | undefined> => {
  const known = await vault.publishedArticle(note);
  if (known === undefined || known === "unknown") return known;
  if (known.unknown.length === 0) return known.article;
  for (const hash of new Set(known.unknown)) {
    const blob = await imageBlob(hash);
    if (blob._tag === "Ok") await vault.keepGitBlob(hash, blob.value);
    else if (blob.error.problem !== "noImages") return "unknown";
  }
  const now = await vault.publishedArticle(note);
  return now === "unknown" ? now : now?.article;
};

/** What the branch `branch` of `repo` says to `token`: until when it is good, once it may write there. */
export const checkToken = (token: string, repo: string, branch: string) =>
  gen(async function* () {
    const { expires } = yield* await gitHubBranch(token, repo, branch).check();
    return yield* ok({ token, repo, expires });
  });
