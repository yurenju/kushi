// Publishing (發布) a vault's notes through its Kushi server (ADR 0027): what
// the server says of the GitHub token (GitHub 金鑰), and what it is asked to
// do. The token goes to the server as it is typed, and is kept nowhere here.
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import {
  type AsyncResult,
  err,
  fromPromise,
  ok,
  type Result,
} from "@kushi/core/lib/result/index.ts";
import {
  API_VERSION_HEADER,
  type HttpInit,
  type HttpResponse,
} from "@kushi/core/sync/http-server-vault.ts";
import { API_VERSION } from "@kushi/core/sync/index.ts";
import type { ChangedElsewhere, Removal } from "@kushi/core/core/publishing/index.ts";
import {
  type ArticleBody,
  parsePublishedBody,
  parsePublishedInside,
  parsePublishingBody,
  parsePublishingRefusal,
  type PublishBody,
  type PublishedBody,
  type PublishingBody,
  publishingPaths,
  type PublishingProblem,
  type StoredToken,
  type TokenBody,
  type UnpublishBody,
} from "@kushi/core/sync/publishing-http.ts";
import type { DeviceSetting } from "./kushi-server-vault.ts";

/** Why it was not done; `noAnswer`, the Kushi server said nothing of use, so it may be. */
export type PublishingFailed = {
  readonly why: PublishingProblem | "noAnswer";
  /** Whether the note may be published all the same, by this try or an earlier one. */
  readonly unfinished: boolean;
  /** What it is about, for `changed`, `confirm`, and `occupied` or `otherArticles`. */
  readonly changed?: ChangedElsewhere;
  readonly removal?: Removal;
  readonly occupied?: readonly string[];
};

/** `fetch`, whose request can be given up: @kushi/core has no `AbortSignal`. */
export type AbortableFetch = (
  url: string,
  init: HttpInit & { readonly signal?: AbortSignal },
) => Promise<HttpResponse>;

const NO_ANSWER: PublishingFailed = { why: "noAnswer", unfinished: true };

/** What is known of publishing on a server that has it. */
export type PublishingShown = {
  /** The token stored, null for none; undefined while the server has not said since the app started. */
  readonly token: StoredToken | null | undefined;
  /** Whether it updates (更新) what is published; undefined while it has not said. */
  readonly updates: boolean | undefined;
  /** Whether it takes that down (取消發布); the same. */
  readonly unpublishes: boolean | undefined;
  /** What it said last of each article asked about, by where that is in the repo. */
  readonly articles: ReadonlyMap<string, ArticleBody>;
};

export type PublishingSource = {
  /** Undefined while the server is not known to have publishing: nothing about it is shown. */
  readonly getSnapshot: () => PublishingShown | undefined;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Asks the server again; what is known stays when it cannot say. Gives
   * whether a try to publish `note` may have worked with nobody told, and
   * what the server knows of the article it is published as; undefined when it did not say.
   */
  readonly read: (
    note?: NotePath,
  ) => Promise<
    { readonly unfinished: boolean; readonly article: ArticleBody | undefined } | undefined
  >;
  /** Has the server check the token with GitHub, and store it, unless `givenUp` before that. */
  readonly setToken: (body: TokenBody, givenUp: AbortSignal) => AsyncResult<void, PublishingFailed>;
  readonly deleteToken: () => AsyncResult<void, PublishingFailed>;
  /** Publishes the note at `path`, or updates its article, as `body` says. */
  readonly publish: (
    path: NotePath,
    body: PublishBody,
  ) => AsyncResult<PublishedBody, PublishingFailed>;
  /** Takes the article of the note at `path` down (取消發布), as `body` says. */
  readonly unpublish: (
    path: NotePath,
    body: UnpublishBody,
  ) => AsyncResult<PublishedBody, PublishingFailed>;
  /** The notes at or below `path` that are published, as the server has them; undefined when it does not say. */
  readonly inside: (path: NotePath) => Promise<readonly NotePath[] | undefined>;
};

export const createPublishingSource = (options: {
  readonly server: string;
  readonly vault: string;
  readonly fetch: AbortableFetch;
  readonly accessToken: () => Promise<string>;
  /** Whether the server had publishing when last asked: offline, it is still shown, off. */
  readonly supported: DeviceSetting<boolean>;
}): PublishingSource => {
  const { server, vault, supported } = options;
  const listeners = new Set<() => void>();
  const nothing: PublishingShown = {
    ...{ token: undefined, updates: undefined, unpublishes: undefined },
    articles: new Map(),
  };
  let shown: PublishingShown | undefined = supported.read() ? nothing : undefined;
  /** How many reads have begun, and which of them the last of each article is from: one begun before a note was published may end after. */
  let reads = 0;
  const readIn = new Map<string, number>();
  const become = (next: PublishingShown | undefined) => {
    supported.write(next !== undefined);
    shown = next;
    for (const listener of listeners) listener();
  };

  const request = (method: string, path: string, body?: unknown, signal?: AbortSignal) =>
    fromPromise(
      async (): Promise<HttpResponse> =>
        options.fetch(`${server}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${await options.accessToken()}`,
            [API_VERSION_HEADER]: String(API_VERSION),
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          ...(signal === undefined ? {} : { signal }),
        }),
      () => NO_ANSWER,
    );

  /** What the server answered, or why it did not do it. */
  const answered = async <T>(
    asked: AsyncResult<HttpResponse, PublishingFailed>,
    parse: (body: unknown) => T | undefined,
  ): Promise<Result<T, PublishingFailed>> => {
    const response = await asked;
    if (response._tag === "Err") return response;
    const read = await fromPromise(
      async (): Promise<unknown> =>
        response.value.status === 204 ? undefined : response.value.json(),
      () => NO_ANSWER,
    );
    if (read._tag === "Err") return read;
    if (response.value.status >= 300) {
      const refused = parsePublishingRefusal(read.value);
      if (refused === undefined) return err(NO_ANSWER);
      const { problem, ...about } = refused;
      return err({ why: problem, ...about });
    }
    const parsed = parse(read.value);
    return parsed === undefined ? err(NO_ANSWER) : ok(parsed);
  };

  const taken = (
    answer: Result<PublishingBody, PublishingFailed>,
  ): Result<void, PublishingFailed> => {
    if (answer._tag === "Err") return answer;
    become({ ...(shown ?? nothing), token: answer.value.token });
    return ok(undefined);
  };

  const read: PublishingSource["read"] = async (note) => {
    reads += 1;
    const turn = reads;
    const asked = request("GET", publishingPaths.state(vault, note));
    const response = await asked;
    // A server from before publishing, or a sign-in that may not use it.
    if (response._tag === "Ok" && [403, 404].includes(response.value.status)) {
      become(undefined);
      return { unfinished: false, article: undefined };
    }
    const answer = await answered(asked, parsePublishingBody);
    if (answer._tag === "Err") return undefined;
    const { token, article, unfinished = false } = answer.value;
    const { updates = false, unpublishes = false } = answer.value;
    const isLast = article !== undefined && turn > (readIn.get(article.to) ?? 0);
    if (isLast) readIn.set(article.to, turn);
    const articles = shown?.articles ?? nothing.articles;
    become({
      token,
      updates,
      unpublishes,
      articles: isLast ? new Map(articles).set(article.to, article) : articles,
    });
    return { unfinished, article };
  };

  /** Asks for the article of a note to be published, or taken down: once that is so, nothing is known of it any more. */
  const send = async (path: string, body: PublishBody | UnpublishBody) => {
    const answer = await answered(request("POST", path, body), parsePublishedBody);
    const at = answer._tag === "Ok" ? answer.value.unpublished : undefined;
    if (at !== undefined && shown !== undefined) {
      readIn.set(at, reads);
      become({ ...shown, articles: new Map([...shown.articles].filter(([to]) => to !== at)) });
    }
    return answer;
  };

  return {
    getSnapshot: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    setToken: async (body, givenUp) => {
      const answer = await answered(
        request("PUT", publishingPaths.token(vault), body, givenUp),
        parsePublishingBody,
      );
      // Given up too late, the server has it all the same: what it has is shown.
      if (givenUp.aborted) void read();
      return taken(answer);
    },
    deleteToken: async () =>
      taken(
        await answered(request("DELETE", publishingPaths.token(vault)), () => ({ token: null })),
      ),
    publish: (path, body) => send(publishingPaths.publish(vault, path), body),
    unpublish: (path, body) => send(publishingPaths.unpublish(vault, path), body),
    inside: async (path) => {
      const asked = request("GET", publishingPaths.inside(vault, path));
      const answer = await answered(asked, parsePublishedInside);
      return answer._tag === "Ok" ? answer.value.published : undefined;
    },
  };
};
