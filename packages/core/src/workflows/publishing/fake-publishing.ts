// Publishing (發布) as a Kushi server does it, for the app's tests, with a
// repo in memory in place of GitHub. It works the article out from what the
// vault has, as the real one does, so a test proves that the preview is what
// goes out.
import { isSameRepo, removalOf, repoChanges } from "../../core/publishing/index.ts";
import { isDay } from "../../core/tasks/index.ts";
import { parseSettingsFile, settingsPath } from "../../core/settings/index.ts";
import { linkedFilesOfPaths } from "../../core/links/index.ts";
import { isImagePath, isNote, isWithin, type NotePath } from "../../core/vault/index.ts";
import {
  type FilledIn,
  filledIn,
  type ImageContent,
  publicationOf,
  type PublishedArticle,
  publishedAt,
  unpublishingOf,
  withProperties,
} from "../../editor/core/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import { panic, type Result } from "../../lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "../../lib/utf8/index.ts";
import type { MemoryServerVault } from "../../sync/index.ts";
import type {
  PublishBody,
  PublishedBody,
  PublishedInsideBody,
  PublishingBody,
  PublishingProblem,
  PublishingRefusal,
  StoredToken,
} from "../../sync/publishing-http.ts";
import type { GitBlobOf } from "./standings.ts";

/**
 * What goes wrong next: a refusal; `lost`, the commit is made and nobody
 * hears of it; or `unheard`, all of it is done, and only the answer is lost.
 */
export type FakeProblem = PublishingProblem | "lost" | "unheard";
/** A refusal that says more than its reason. */
export type FakeRefusal = Omit<PublishingRefusal, "error">;

const textAt = (body: Readonly<Record<string, unknown>>, key: string): string => {
  const value = body[key];
  return typeof value === "string" ? value : "";
};

const updateIn = (raw: Readonly<Record<string, unknown>>) =>
  typeof raw["overwrite"] === "string" ? { overwrite: raw["overwrite"] } : {};

const publishBody = (body: Readonly<Record<string, unknown>>): PublishBody => {
  const day = textAt(body, "day");
  const answers = isRecord(body["answers"]) ? body["answers"] : {};
  return {
    day: isDay(day) ? day : panic("the app sends a day"),
    name: textAt(body, "name"),
    answers: Object.fromEntries(Object.keys(answers).map((name) => [name, textAt(answers, name)])),
    hash: textAt(body, "hash"),
    ...(isRecord(body["update"]) ? { update: updateIn(body["update"]) } : {}),
  };
};

export type FakePublishing = ReturnType<typeof fakePublishing>;

/** `gitBlobOf` is to be the one the app goes by; `initial`, the token stored to begin with. */
export const fakePublishing = (gitBlobOf: GitBlobOf, initial?: StoredToken) => {
  let token = initial ?? null;
  let problem: FakeProblem | undefined;
  let held: Promise<void> | undefined;
  /** How many requests were given up before they were answered. */
  let givenUp = 0;
  /** The files of the repo, by path; an image as its hash. */
  const repo = new Map<string, string>();
  /** What was last sent of each article, by its place; an image has the hash of its hash for a blob. */
  const articles = new Map<string, PublishedArticle>();
  /** What was filled in in the note of each. */
  const filled = new Map<string, readonly FilledIn[]>();
  let updates = true;
  let unpublishes = true;
  let readsFail = false;
  /** The notes it was asked about, oldest first. */
  const reads: NotePath[] = [];
  const bodies: Readonly<Record<string, unknown>>[] = [];
  /** What was published and not written back, by note. */
  const unwritten = new Map<string, () => Promise<PublishedBody>>();

  const textIn = async (vault: MemoryServerVault, path: NotePath) => {
    const read = await vault.read(path);
    if (read._tag === "Err") return undefined;
    const text = decodeUtf8(read.value.content);
    return text._tag === "Err" ? undefined : { text: text.value, version: read.value.version };
  };

  const publish = async (
    vault: MemoryServerVault,
    note: NotePath,
    body: PublishBody,
  ): Promise<PublishedBody | FakeProblem | FakeRefusal> => {
    const earlier = unwritten.get(note);
    if (earlier !== undefined) return earlier();
    const parsed = parseSettingsFile((await textIn(vault, settingsPath))?.text ?? "{}");
    const read = await textIn(vault, note);
    if (parsed._tag === "Err" || read === undefined) return "outdated";
    const settings = parsed.value.publishing;
    if (token === null) return "noToken";
    if (!isSameRepo(token.repo, settings.repo)) return "anotherRepo";
    const answers = new Map(Object.entries(body.answers));
    const listing = await vault.list();
    const files = (listing._tag === "Ok" ? listing.value.entries : []).filter(
      (entry) => entry.kind === "file",
    );
    const contents = new Map<NotePath, ImageContent>();
    for (const { path, hash } of files.filter((file) => isImagePath(file.path))) {
      const image = await vault.read(path);
      if (image._tag === "Ok") contents.set(path, { hash, size: image.value.content.byteLength });
    }
    const at = publishedAt(read.text);
    if (at !== undefined && body.update === undefined) return "published";
    if (at === undefined && body.update !== undefined) return "outdated";
    const article = at && (articles.get(at.to) ?? {});
    const it = publicationOf({
      ...body,
      article,
      path: note,
      text: read.text,
      settings,
      answers,
      files: linkedFilesOfPaths(files.map(({ path }) => path)),
      content: (image) => contents.get(image),
    });
    if (it.obstacles.some(({ _tag }) => _tag === "MissingImages")) return "noImages";
    if (it.hash !== body.hash) return "outdated";
    if (it.obstacles.length > 0) return "obstacles";
    const sent = [
      { path: it.to, holds: it.text },
      ...it.images.map(({ to, content }) => ({
        path: to,
        holds: content?.hash ?? "",
        hash: content?.hash ?? "",
      })),
    ];
    const blobs = await Promise.all(
      sent.map(async ({ holds, ...file }) => ({ ...file, blob: await gitBlobOf(holds) })),
    );
    const there = new Map<string, string>();
    for (const [each, holds] of repo) there.set(each, await gitBlobOf(holds));
    const changes = repoChanges({
      files: blobs,
      last: article,
      there: (each) => there.get(each),
      agreed: body.update?.overwrite,
    });
    if (changes._tag === "Occupied") {
      return article === undefined ? "taken" : { problem: "occupied", occupied: changes.paths };
    }
    if (changes._tag === "ChangedElsewhere") return { problem: "changed", changed: changes.about };
    for (const each of changes.remove) repo.delete(each);
    for (const { path: each, holds } of sent) repo.set(each, holds);
    const unchanged = changes.write.length + changes.remove.length === 0;
    articles.set(it.to, {
      ...(article ?? { day: body.day, name: body.name }),
      files: blobs,
    });
    if (article === undefined) filled.set(it.to, filledIn(it.changes));
    const writeBack = async (isEarlier: boolean): Promise<PublishedBody> => {
      const now = (await textIn(vault, note)) ?? panic("the note is gone");
      const written = encodeUtf8(withProperties(now.text, it.changes));
      await vault.write(note, written, now.version);
      unwritten.delete(note);
      return { url: it.url, earlier: isEarlier, written: true, unchanged };
    };
    if (problem === "lost") {
      problem = undefined;
      unwritten.set(note, () => writeBack(true));
      return "lost";
    }
    const done = await writeBack(false);
    if (problem !== "unheard") return done;
    problem = undefined;
    return "unheard";
  };

  const unpublish = async (
    vault: MemoryServerVault,
    note: NotePath,
    agreed: string | undefined,
  ): Promise<PublishedBody | FakeProblem | FakeRefusal> => {
    const earlier = unwritten.get(note);
    if (earlier !== undefined) return earlier();
    const parsed = parseSettingsFile((await textIn(vault, settingsPath))?.text ?? "{}");
    const read = await textIn(vault, note);
    if (parsed._tag === "Err" || read === undefined) return "outdated";
    const at = publishedAt(read.text);
    if (at === undefined) return "notPublished";
    const { to, url = "" } = at;
    const article = articles.get(to) ?? {};
    const settings = parsed.value.publishing;
    const inside = [...repo].filter(([path]) => path.startsWith(to.replace(/[^/]*$/, "")));
    const plan = removalOf({
      ...{ repo: settings.repo, branch: settings.branch, to },
      ...{ files: article.files, ofOthers: [], agreed },
      paths: inside.map(([path]) => path),
      tree: await gitBlobOf(JSON.stringify(inside)),
    });
    if (plan._tag === "TooManyFiles") return "tooManyFiles";
    if (plan._tag === "OtherArticles") return { problem: "otherArticles", occupied: plan.paths };
    if (plan._tag === "Confirm") return { problem: "confirm", removal: plan.about };
    for (const path of plan.paths) repo.delete(path);
    const { changes } = unpublishingOf({
      ...{ path: note, text: read.text, settings, article },
      filled: filled.get(to),
    });
    articles.delete(to);
    filled.delete(to);
    const writeBack = async (isEarlier: boolean): Promise<PublishedBody> => {
      const now = (await textIn(vault, note)) ?? panic("the note is gone");
      await vault.write(note, encodeUtf8(withProperties(now.text, changes)), now.version);
      unwritten.delete(note);
      return { url, earlier: isEarlier, written: true, unpublished: to };
    };
    if (problem === "lost") {
      problem = undefined;
      unwritten.set(note, () => writeBack(true));
      return "lost";
    }
    const done = await writeBack(false);
    if (problem !== "unheard") return done;
    problem = undefined;
    return "unheard";
  };

  return {
    /** The files sent to the repo so far, by path. */
    repo: (): ReadonlyMap<string, string> => repo,
    /** `files` of an article, its own first, were sent before: an image as the hash of its content. */
    sentBefore: async (
      files: Readonly<Record<string, string>>,
      first: Pick<PublishedArticle, "day" | "name"> = {},
    ): Promise<void> => {
      const sent = await Promise.all(
        Object.entries(files).map(async ([path, holds], index) => {
          repo.set(path, holds);
          const file = { path, blob: await gitBlobOf(holds) };
          return index === 0 ? file : { ...file, hash: holds };
        }),
      );
      articles.set(sent[0]?.path ?? "", { ...first, files: sent });
    },
    /** Someone else has `text` at `path` in the repo, or takes away what is there. */
    changeInRepo: (path: string, text: string | undefined) => {
      if (text === undefined) repo.delete(path);
      else repo.set(path, text);
    },
    /** It does not know what it sent, as when the settings name another repo since. */
    forgetSent: () => articles.clear(),
    /** It is from before articles could be updated (更新). */
    becomeOlder: () => {
      updates = false;
    },
    /** It is from before they could be taken down (取消發布). */
    becomeOlderThanUnpublishing: () => {
      unpublishes = false;
    },
    /** Whether it fails to say how things stand, from now on. */
    failReads: (fail: boolean) => {
      readsFail = fail;
    },
    /** The notes it was asked about, oldest first. */
    reads: (): readonly NotePath[] => [...reads],
    /** What it was asked to store or publish, oldest first. */
    asked: (): readonly Readonly<Record<string, unknown>>[] => [...bodies],
    /** The token stored. */
    token: () => token,
    /** How many requests the app gave up before they were answered. */
    givenUp: () => givenUp,
    /** The next request to change something ends so. */
    failNext: (next: FakeProblem) => {
      problem = next;
    },
    /** Whether one still will. */
    isToFail: () => problem !== undefined,
    /** Answers no request to change something until what this gives is called. */
    hold: (): (() => void) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      held = promise;
      return resolve;
    },
    /** Answers `asked`, such as `PUT github-token`. */
    answer: async (
      asked: string,
      vault: MemoryServerVault,
      path: Result<NotePath, unknown>,
      raw: unknown,
      signal?: { readonly aborted: boolean },
    ): Promise<
      PublishingBody | PublishedInsideBody | PublishedBody | FakeProblem | FakeRefusal
    > => {
      if (asked === "GET inside" && unpublishes) {
        if (readsFail || path._tag === "Err") return "unheard";
        const listing = await vault.list();
        const published: NotePath[] = [];
        for (const each of listing._tag === "Ok" ? listing.value.entries : []) {
          if (!isNote(each.path) || !isWithin(each.path, path.value)) continue;
          const read = await textIn(vault, each.path);
          if (publishedAt(read?.text ?? "") !== undefined) published.push(each.path);
        }
        return { published };
      }
      if (asked === "GET publishing" || asked === "GET inside") {
        if (path._tag === "Ok") reads.push(path.value);
        if (readsFail) return "unheard";
        const unfinished = path._tag === "Ok" && unwritten.has(path.value);
        if (!updates || path._tag === "Err") return { token, unfinished };
        const at = publishedAt((await textIn(vault, path.value))?.text ?? "");
        const settings = parseSettingsFile((await textIn(vault, settingsPath))?.text ?? "{}");
        const { files, ...first } = (at && articles.get(at.to)) ?? {};
        const known = { ...first, ...(files === undefined ? {} : { files }) };
        return {
          ...{ token, unfinished, updates, unpublishes },
          ...(settings._tag === "Err" || at === undefined
            ? {}
            : {
                article: { ...known, repo: settings.value.publishing.repo, to: at.to },
              }),
        };
      }
      const body = isRecord(raw) ? raw : {};
      if (asked !== "DELETE github-token") bodies.push(body);
      await held;
      // As the runtime stops a request whose client is gone.
      if (signal?.aborted === true) {
        givenUp += 1;
        return Promise.reject(new TypeError("aborted"));
      }
      if (problem !== undefined && problem !== "lost" && problem !== "unheard") {
        const failed = problem;
        problem = undefined;
        return failed;
      }
      if (asked === "POST publish") {
        const note = path._tag === "Ok" ? path.value : panic("no path of a note");
        return publish(vault, note, publishBody(body));
      }
      if (asked === "POST unpublish") {
        const note = path._tag === "Ok" ? path.value : panic("no path of a note");
        const { agreed } = body;
        return unpublish(vault, note, typeof agreed === "string" ? agreed : undefined);
      }
      token =
        asked === "PUT github-token"
          ? { repo: textAt(body, "repo"), expires: "2027-12-30T00:00:00.000Z" }
          : null;
      return { token };
    },
  };
};
