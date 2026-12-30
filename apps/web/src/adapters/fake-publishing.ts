// Publishing (發布) as a Kushi server does it, for the app's tests, with a
// repo in memory in place of GitHub. It works the article out from what the
// vault has, as the real one does, so a test proves that the preview is what
// goes out.
import { isSameRepo } from "@kushi/core/core/publishing/index.ts";
import { isDay } from "@kushi/core/core/tasks/index.ts";
import { parseSettingsFile, settingsPath } from "@kushi/core/core/settings/index.ts";
import { linkedFilesOfPaths } from "@kushi/core/core/links/index.ts";
import { isImagePath, type NotePath } from "@kushi/core/core/vault/index.ts";
import { type ImageContent, publicationOf, withProperties } from "@kushi/core/editor/core/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic, type Result } from "@kushi/core/lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import type { MemoryServerVault } from "@kushi/core/sync/index.ts";
import type {
  PublishBody,
  PublishedBody,
  PublishingBody,
  PublishingProblem,
  StoredToken,
} from "@kushi/core/sync/publishing-http.ts";

/** What goes wrong next: a refusal, or `lost`, it is done and nobody hears of it. */
export type FakeProblem = PublishingProblem | "lost";

const textAt = (body: Readonly<Record<string, unknown>>, key: string): string => {
  const value = body[key];
  return typeof value === "string" ? value : "";
};

const publishBody = (body: Readonly<Record<string, unknown>>): PublishBody => {
  const day = textAt(body, "day");
  const answers = isRecord(body["answers"]) ? body["answers"] : {};
  return {
    day: isDay(day) ? day : panic("the app sends a day"),
    name: textAt(body, "name"),
    answers: Object.fromEntries(Object.keys(answers).map((name) => [name, textAt(answers, name)])),
    hash: textAt(body, "hash"),
  };
};

export type FakePublishing = ReturnType<typeof fakePublishing>;

export const fakePublishing = (initial?: StoredToken) => {
  let token = initial ?? null;
  let problem: FakeProblem | undefined;
  let held: Promise<void> | undefined;
  /** How many requests were given up before they were answered. */
  let givenUp = 0;
  /** The files of the repo, by path; an image as its hash. */
  const repo = new Map<string, string>();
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
  ): Promise<PublishedBody | FakeProblem> => {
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
    const it = publicationOf({
      ...body,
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
    if (repo.has(it.to)) return "taken";
    repo.set(it.to, it.text);
    for (const { to, content } of it.images) repo.set(to, content?.hash ?? "");
    const writeBack = async (isEarlier: boolean): Promise<PublishedBody> => {
      const now = (await textIn(vault, note)) ?? panic("the note is gone");
      const written = encodeUtf8(withProperties(now.text, it.changes));
      await vault.write(note, written, now.version);
      unwritten.delete(note);
      return { url: it.url, earlier: isEarlier, written: true };
    };
    if (problem === "lost") {
      problem = undefined;
      unwritten.set(note, () => writeBack(true));
      return "lost";
    }
    return writeBack(false);
  };

  return {
    /** The files sent to the repo so far, by path. */
    repo: (): ReadonlyMap<string, string> => repo,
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
      signal?: AbortSignal,
    ): Promise<PublishingBody | PublishedBody | FakeProblem> => {
      if (asked === "GET publishing") {
        return { token, unfinished: path._tag === "Ok" && unwritten.has(path.value) };
      }
      const body = isRecord(raw) ? raw : {};
      if (asked !== "DELETE github-token") bodies.push(body);
      await held;
      // As the runtime stops a request whose client is gone.
      if (signal?.aborted === true) {
        givenUp += 1;
        return Promise.reject(new TypeError("aborted"));
      }
      if (problem !== undefined && problem !== "lost") {
        const failed = problem;
        problem = undefined;
        return failed;
      }
      if (asked === "POST publish") {
        const note = path._tag === "Ok" ? path.value : panic("no path of a note");
        return publish(vault, note, publishBody(body));
      }
      token =
        asked === "PUT github-token"
          ? { repo: textAt(body, "repo"), expires: "2027-12-30T00:00:00.000Z" }
          : null;
      return { token };
    },
  };
};
