// Publishing (發布) a note: putting its article and images into the repo as one commit,
// and its properties into the note (ADR 0027). The vault keeps what a commit
// was for before any branch has it, so that a try whose end nobody heard is
// completed by the next one, not made twice.
import { env } from "cloudflare:workers";
import { isSameRepo } from "@kushi/core/core/publishing/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { ArticleImage, Publication } from "@kushi/core/editor/core/index.ts";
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
  PublishBody,
  PublishedBody,
  PublishingProblem,
} from "@kushi/core/sync/publishing-http.ts";
import type { VaultObject } from "../vault/vault-object.ts";
import { type GitHubBranch, gitHubBranch, GitHubSaysNo, type SentFile } from "./github.ts";
import { type Attempt, isTokenFor, type NewAttempt } from "./store.ts";

/** How often a commit is made anew because others added to the branch meanwhile. */
const TRIES = 4;

/** Why the note was not published now; `unfinished`, an earlier try may still have done it. */
export class NotPublished {
  readonly _tag = "NotPublished";
  constructor(
    readonly problem: PublishingProblem,
    readonly unfinished: boolean,
  ) {}
}

const no = (problem: PublishingProblem) => fail(new GitHubSaysNo(problem));

const isPublished = ({ obstacles }: Publication): boolean =>
  obstacles.some(({ _tag }) => _tag === "AlreadyPublished");

type Vault = DurableObjectStub<VaultObject>;
type Published = AsyncResult<PublishedBody, GitHubSaysNo>;

/** Whether the branch has the commit of `attempt`. */
const landed = (github: GitHubBranch, attempt: Attempt): AsyncResult<boolean, GitHubSaysNo> =>
  gen(async function* () {
    const there = yield* await github.blobAt(yield* await github.head(), attempt.to);
    // Not there, or not any more: the note is not published.
    if (there === undefined) return false;
    if (attempt.files.some(({ path, blob }) => path === attempt.to && blob === there)) return true;
    // Someone changed it since, or it is another's.
    return yield* await github.hasCommit(attempt.commit, attempt.to);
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
  return mapError(await published, ({ problem }) => new NotPublished(problem, unfinished));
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
    const { publication, repo, branch, token, attempts } = known;
    if (token === undefined) return yield* no("noToken");
    if (!isTokenFor(token, repo)) return yield* no("anotherRepo");

    for (const attempt of attempts) {
      if (!isSameRepo(attempt.repo, repo)) continue;
      const there = yield* await landed(gitHubBranch(token.token, repo, attempt.branch), attempt);
      if (there) {
        const written = await vault.finishPublishing(attempt, actor);
        return { url: attempt.url, earlier: true, written };
      }
      if (attempt.mayLand) return yield* no("unsure");
      await vault.forgetPublishing(attempt.commit);
    }

    const { to, url, changes, obstacles, hash } = publication;
    if (isPublished(publication)) return yield* no("published");
    // The app saw every image, so one missing here is gone since, or never got here.
    if (obstacles.some(({ _tag }) => _tag === "MissingImages")) return yield* no("noImages");
    if (hash !== body.hash) return yield* no("outdated");
    if (obstacles.length > 0) return yield* no("obstacles");
    const attempt = yield* await commitTo(
      gitHubBranch(token.token, repo, branch),
      { repo, branch, to, url, changes },
      {
        text: publication.text,
        images: publication.images,
        message: `Publish ${body.name}`,
      },
      {
        renew: () => vault.renewPublishing(claim),
        begin: (made) => vault.beginPublishing(claim, path, body, made),
        forget: (commit) => vault.forgetPublishing(commit),
      },
    );
    return { url, earlier: false, written: await vault.finishPublishing(attempt, actor) };
  });

/** What is sent: the article's text and its images, and what the commit says. */
type Sent = {
  readonly text: string;
  readonly images: readonly ArticleImage[];
  readonly message: string;
};

/**
 * Makes a blob in the repo of each of `images`, one after the other, so that
 * no more than a piece of one is ever here. `renew` is called after each:
 * together they may take longer than a note stays claimed.
 */
const sendImages = (
  github: GitHubBranch,
  images: readonly ArticleImage[],
  renew: () => Promise<boolean>,
): AsyncResult<readonly SentFile[], GitHubSaysNo> =>
  gen(async function* () {
    const files: SentFile[] = [];
    for (const { to, content } of images) {
      const stored = yield* await fromPromise(
        () => env.ATTACHMENTS.get(content?.hash ?? ""),
        () => new GitHubSaysNo("imagesFailed"),
      );
      if (stored === null) return yield* no("noImages");
      files.push({ path: to, blob: yield* await github.writeImage(stored.body, stored.size) });
      if (!(await renew())) return yield* no("underWay");
    }
    return files;
  });

/** Has the branch take one more commit, with the article and its images in it; what it was for is given back. */
const commitTo = (
  github: GitHubBranch,
  about: Omit<NewAttempt, "commit" | "files">,
  { text, images, message }: Sent,
  attempts: {
    /** Keeps the note for this request for as long again; false when another may have it. */
    readonly renew: () => Promise<boolean>;
    /** Right before the branch is to take it: keeps it, or says why it is not to be any more. */
    readonly begin: (attempt: NewAttempt) => Promise<PublishingProblem | undefined>;
    readonly forget: (commit: string) => Promise<void>;
  },
): AsyncResult<NewAttempt, GitHubSaysNo> =>
  gen(async function* () {
    let files: readonly SentFile[] | undefined;
    for (let tries = 0; tries < TRIES; tries += 1) {
      const head = yield* await github.head();
      if ((yield* await github.blobAt(head, about.to)) !== undefined) return yield* no("taken");
      files ??= [
        { path: about.to, blob: yield* await github.writeBlob(text) },
        ...(yield* await sendImages(github, images, attempts.renew)),
      ];
      for (const { path, blob } of files) {
        const there = yield* await github.blobAt(head, path);
        // The same image, left there by an article since taken away, is no one else's.
        if (there !== undefined && there !== blob) return yield* no("taken");
      }
      const commit = yield* await github.commit(head, files, message);
      const attempt = { ...about, commit, files };
      const refused = await attempts.begin(attempt);
      if (refused !== undefined) return yield* no(refused);
      const advanced = await github.advance(head, commit);
      if (advanced._tag === "Ok" && advanced.value === "done") return attempt;
      const isUnsure = advanced._tag === "Err" && advanced.error.problem === "unsure";
      if (!isUnsure) await attempts.forget(commit);
      yield* advanced;
    }
    return yield* no("busy");
  });

/** What the branch `branch` of `repo` says to `token`: until when it is good, once it may write there. */
export const checkToken = (token: string, repo: string, branch: string) =>
  gen(async function* () {
    const { expires } = yield* await gitHubBranch(token, repo, branch).check();
    return yield* ok({ token, repo, expires });
  });
