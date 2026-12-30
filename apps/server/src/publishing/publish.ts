// Publishing (發布) a note, updating (更新) one that is, and taking its article down
// (取消發布): putting that and its images into the repo, or out of it, as one commit, and
// its properties into the note, or out of it (ADR 0027). The vault keeps what a commit
// was for before any branch has it, so that a try whose end nobody heard is
// completed by the next one, not made twice.
import { env } from "cloudflare:workers";
import {
  isSameRepo,
  isUpdatedAt,
  removalOf,
  repoChanges,
} from "@kushi/core/core/publishing/index.ts";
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
  UnpublishBody,
} from "@kushi/core/sync/publishing-http.ts";
import type { VaultObject } from "../vault/vault-object.ts";
import { gitBlobIn, gitBlobOf } from "./git-blob.ts";
import { type GitHubBranch, gitHubBranch, GitHubSaysNo, type Head } from "./github.ts";
import { type Attempt, type GitHubToken, isTokenFor, type NewAttempt } from "./store.ts";

/** How often a commit is made anew because others added to the branch meanwhile. */
const TRIES = 4;

/** How many files of other articles are named where they keep one from being taken down. */
const OTHERS_TOLD = 3;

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

/** Does `act` with the note at `path` of `vault`, and its article, claimed: one at a time, another device's request meanwhile is told so. */
const claimed = async (
  vault: Vault,
  path: NotePath,
  act: (claim: string) => Published,
): AsyncResult<PublishedBody, NotPublished> => {
  const claim = await vault.claimPublishing(path);
  if (claim === undefined) return err(new NotPublished("underWay", true));
  const done = act(claim);
  const release = () => vault.releasePublishing(claim, path);
  // After a defect too: the next try is not to wait for the claim to end.
  const unfinished = await done.then(release, release);
  return mapError(await done, ({ problem, about }) => new NotPublished(problem, unfinished, about));
};

/**
 * Publishes the note at `path` of `vault` as `body` says: what the vault has,
 * if that is what the person saw. `actor` is who does.
 */
export const publish = (vault: Vault, path: NotePath, body: PublishBody, actor: string) =>
  claimed(vault, path, (claim) => publishClaimed(vault, claim, path, body, actor));

/**
 * Takes down (取消發布) the article of the note at `path` of `vault`, once
 * the person agreed to lose the folder as it is.
 */
export const unpublish = (vault: Vault, path: NotePath, body: UnpublishBody, actor: string) =>
  claimed(vault, path, (claim) => unpublishClaimed(vault, claim, path, body, actor));

/** The token, where it may be used for `repo`. */
const tokenFor = (
  token: GitHubToken | undefined,
  repo: string,
): AsyncResult<string, GitHubSaysNo> =>
  gen(async function* () {
    if (token === undefined) return yield* no("noToken");
    return isTokenFor(token, repo) ? token.token : yield* no("anotherRepo");
  });

/**
 * Settles the earlier tries of the note at `path`, and of its article, in
 * `repo`. Gives what the note's own came to; or `again`, as one that worked changed what is
 * known of the article, and `wanted` comes after it; or undefined: there is nothing to it.
 */
const settle = (
  vault: Vault,
  { attempts, repo, token }: { attempts: readonly Attempt[]; repo: string; token: string },
  path: NotePath,
  wanted: "publish" | "unpublish",
  actor: string,
): AsyncResult<PublishedBody | "again" | undefined, GitHubSaysNo> =>
  gen(async function* () {
    for (const attempt of attempts) {
      if (!isSameRepo(attempt.repo, repo)) continue;
      const there = yield* await landed(gitHubBranch(token, repo, attempt.branch), attempt);
      if (there) {
        const written = await vault.finishPublishing(attempt, actor);
        const { url, takesDown } = attempt;
        if (attempt.note === path && (takesDown === true || wanted === "publish")) {
          const unpublished = takesDown === true ? { unpublished: attempt.to } : {};
          return { url, earlier: true, written, ...unpublished };
        }
        // Not of one whose note is still to be told, in the trash: what is known of the article has it.
        const isNew = attempt.files.length > 0 || attempt.removed !== undefined;
        if (attempt.note === path || isNew) return "again";
        continue;
      }
      if (attempt.mayLand) return yield* no("unsure");
      await vault.forgetPublishing(attempt.commit);
    }
    return undefined;
  });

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
    const { publication, repo, branch, attempts, article } = known;
    const token = yield* await tokenFor(known.token, repo);
    const settled = yield* await settle(vault, { attempts, repo, token }, path, "publish", actor);
    if (settled === "again") return yield* await publishClaimed(vault, claim, path, body, actor);
    if (settled !== undefined) return settled;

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
      gitHubBranch(token, repo, branch),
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

const unpublishClaimed = (
  vault: Vault,
  claim: string,
  path: NotePath,
  body: UnpublishBody,
  actor: string,
): Published =>
  gen(async function* () {
    const known = await vault.toUnpublish(path);
    if (known === undefined) return yield* no("outdated");
    const { at, repo, branch, attempts, article, ofOthers, changes } = known;
    const token = yield* await tokenFor(known.token, repo);
    const settled = yield* await settle(vault, { attempts, repo, token }, path, "unpublish", actor);
    if (settled === "again") return yield* await unpublishClaimed(vault, claim, path, body, actor);
    if (settled !== undefined) return settled;

    if (at === undefined) return yield* no("notPublished");
    const { to, url = "" } = at;
    if (!isUpdatedAt(to)) return yield* no("badPlace");
    const github = gitHubBranch(token, repo, branch);
    for (let tries = 0; tries < TRIES; tries += 1) {
      const head = yield* await github.head();
      const there = yield* await github.folderAt(head, to.slice(0, to.lastIndexOf("/")));
      const { tree: state, files } = there ?? { tree: "", files: [] };
      const paths = files.map((file) => file.path);
      const plan = removalOf({ to, paths, state, article, ofOthers });
      if (plan._tag === "TooManyFiles") return yield* no("tooManyFiles");
      if (plan._tag === "OtherArticles") {
        return yield* no("otherArticles", { occupied: plan.paths.slice(0, OTHERS_TOLD) });
      }
      // Gone since it was agreed to is as good as taken down.
      if (body.agreed === undefined || (state !== "" && state !== body.agreed)) {
        return yield* no("confirm", { removal: plan.about });
      }
      const isGone = there === undefined;
      const attempt: NewAttempt = {
        ...{ repo, branch, to, url, changes, files: [] },
        commit: isGone
          ? `${head.commit} ${to}`
          : yield* await github.commit(
              head,
              files.map((file) => ({ ...file, blob: null })),
              `Unpublish ${known.name ?? "an article"}`,
            ),
        touched: paths[0] ?? to,
        removed: paths,
        takesDown: true,
      };
      const isDone = yield* await land(github, head, attempt, isGone, {
        begin: (made) => vault.beginUnpublishing(claim, path, made),
        forget: (commit) => vault.forgetPublishing(commit),
      });
      if (!isDone) continue;
      const written = await vault.finishPublishing(attempt, actor);
      return { url, earlier: false, written, unpublished: to };
    }
    return yield* no("busy");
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

/** What is kept of a try while it goes on. */
type Attempts = {
  /** Right before the branch is to take it: keeps it, or says why it is not to be any more. */
  readonly begin: (attempt: NewAttempt) => Promise<PublishingProblem | undefined>;
  readonly forget: (commit: string) => Promise<void>;
};

/**
 * Has the branch go on from `head` to the commit of `attempt`; false when others
 * added to it meanwhile. With `unchanged` the branch has all of it, and is not asked.
 */
const land = (
  github: GitHubBranch,
  head: Head,
  attempt: NewAttempt,
  unchanged: boolean,
  { begin, forget }: Attempts,
): AsyncResult<boolean, GitHubSaysNo> =>
  gen(async function* () {
    const refused = await begin(attempt);
    if (refused !== undefined) return yield* no(refused);
    if (unchanged) return true;
    const advanced = await github.advance(head, attempt.commit);
    if (advanced._tag === "Ok" && advanced.value === "done") return true;
    const isUnsure = advanced._tag === "Err" && advanced.error.problem === "unsure";
    if (!isUnsure) await forget(attempt.commit);
    yield* advanced;
    return false;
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
  attempts: Attempts & {
    /** Keeps the note for this request for as long again; false when another may have it. */
    readonly renew: () => Promise<boolean>;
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
      if (yield* await land(github, head, attempt, unchanged, attempts)) {
        return { attempt, unchanged };
      }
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
