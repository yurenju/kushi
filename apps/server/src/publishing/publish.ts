// Publishing (發布) a note: putting its article into the repo as one commit,
// and its properties into the note (ADR 0027). The vault keeps what a commit
// was for before any branch has it, so that a try whose end nobody heard is
// completed by the next one, not made twice.
import { isSameRepo } from "@kushi/core/core/publishing/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Publication } from "@kushi/core/editor/core/index.ts";
import { type AsyncResult, err, fail, gen, mapError, ok } from "@kushi/core/lib/result/index.ts";
import type {
  PublishBody,
  PublishedBody,
  PublishingProblem,
} from "@kushi/core/sync/publishing-http.ts";
import type { VaultObject } from "../vault/vault-object.ts";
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
  const outcome = await publishClaimed(vault, claim, path, body, actor);
  const unfinished = await vault.releasePublishing(claim, path);
  return mapError(outcome, ({ problem }) => new NotPublished(problem, unfinished));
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
    if (hash !== body.hash) return yield* no("outdated");
    if (obstacles.length > 0) return yield* no("obstacles");
    const attempt = yield* await commitTo(
      gitHubBranch(token.token, repo, branch),
      { repo, branch, to, url, changes },
      { text: publication.text, message: `Publish ${body.name}` },
      {
        begin: (made) => vault.beginPublishing(claim, path, body, made),
        forget: (commit) => vault.forgetPublishing(commit),
      },
    );
    return { url, earlier: false, written: await vault.finishPublishing(attempt, actor) };
  });

/** Has the branch take one more commit, with the article in it; what it was for is given back. */
const commitTo = (
  github: GitHubBranch,
  about: Omit<NewAttempt, "commit" | "files">,
  { text, message }: { readonly text: string; readonly message: string },
  attempts: {
    /** Right before the branch is to take it: keeps it, or says why it is not to be any more. */
    readonly begin: (attempt: NewAttempt) => Promise<PublishingProblem | undefined>;
    readonly forget: (commit: string) => Promise<void>;
  },
): AsyncResult<NewAttempt, GitHubSaysNo> =>
  gen(async function* () {
    let blob: string | undefined;
    for (let tries = 0; tries < TRIES; tries += 1) {
      const head = yield* await github.head();
      if ((yield* await github.blobAt(head, about.to)) !== undefined) return yield* no("taken");
      blob ??= yield* await github.writeBlob(text);
      const files = [{ path: about.to, blob }];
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
