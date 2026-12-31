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
import type { Publisher, PublishingFailed, PublishingShown } from "@kushi/core/sync/publisher.ts";
import {
  parsePublishedBody,
  parsePublishedInside,
  parsePublishingBody,
  parsePublishingRefusal,
  type PublishBody,
  type PublishingBody,
  publishingPaths,
  type TokenBody,
  type UnpublishBody,
} from "@kushi/core/sync/publishing-http.ts";
import type { DeviceSetting } from "./kushi-server-vault.ts";

/** `fetch`, whose request can be given up: @kushi/core has no `AbortSignal`. */
export type AbortableFetch = (
  url: string,
  init: HttpInit & { readonly signal?: AbortSignal },
) => Promise<HttpResponse>;

const NO_ANSWER: PublishingFailed = { why: "noAnswer", unfinished: true };

/** `Publisher`, and what only the settings and the deleting of notes ask for. */
export type PublishingSource = Publisher & {
  /** Has the server check the token with GitHub, and store it, unless `givenUp` before that. */
  readonly setToken: (body: TokenBody, givenUp: AbortSignal) => AsyncResult<void, PublishingFailed>;
  readonly deleteToken: () => AsyncResult<void, PublishingFailed>;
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
