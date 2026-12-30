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
  type Fetch,
  type HttpResponse,
} from "@kushi/core/sync/http-server-vault.ts";
import { API_VERSION } from "@kushi/core/sync/index.ts";
import {
  parsePublishedBody,
  parsePublishingBody,
  parsePublishingRefusal,
  type PublishBody,
  type PublishedBody,
  type PublishingBody,
  publishingPaths,
  type PublishingProblem,
  type StoredToken,
  type TokenBody,
} from "@kushi/core/sync/publishing-http.ts";
import type { DeviceSetting } from "./kushi-server-vault.ts";

/** Why it was not done; `noAnswer`, the Kushi server said nothing of use, so it may be. */
export type PublishingFailed = PublishingProblem | "noAnswer";

/** What is known of publishing on a server that has it. */
export type PublishingShown = {
  /** The token stored, null for none; undefined while the server has not said since the app started. */
  readonly token: StoredToken | null | undefined;
};

export type PublishingSource = {
  /** Undefined while the server is not known to have publishing: nothing about it is shown. */
  readonly getSnapshot: () => PublishingShown | undefined;
  readonly subscribe: (listener: () => void) => () => void;
  /** Asks the server again; what is known stays when it cannot say. */
  readonly read: () => Promise<void>;
  /** Has the server check the token with GitHub, and store it. */
  readonly setToken: (body: TokenBody) => AsyncResult<void, PublishingFailed>;
  readonly deleteToken: () => AsyncResult<void, PublishingFailed>;
  /** Publishes the note at `path` as `body` says. */
  readonly publish: (
    path: NotePath,
    body: PublishBody,
  ) => AsyncResult<PublishedBody, PublishingFailed>;
};

export const createPublishingSource = (options: {
  readonly server: string;
  readonly vault: string;
  readonly fetch: Fetch;
  readonly accessToken: () => Promise<string>;
  /** Whether the server had publishing when last asked: offline, it is still shown, off. */
  readonly supported: DeviceSetting<boolean>;
}): PublishingSource => {
  const { server, vault, supported } = options;
  const listeners = new Set<() => void>();
  let shown: PublishingShown | undefined = supported.read() ? { token: undefined } : undefined;
  const become = (next: PublishingShown | undefined) => {
    supported.write(next !== undefined);
    shown = next;
    for (const listener of listeners) listener();
  };

  const request = (method: string, path: string, body?: unknown) =>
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
        }),
      () => "noAnswer" as const,
    );

  /** What the server answered, or why it did not do it. */
  const answered = async <T>(
    asked: AsyncResult<HttpResponse, "noAnswer">,
    parse: (body: unknown) => T | undefined,
  ): Promise<Result<T, PublishingFailed>> => {
    const response = await asked;
    if (response._tag === "Err") return response;
    const read = await fromPromise(
      async (): Promise<unknown> =>
        response.value.status === 204 ? undefined : response.value.json(),
      () => "noAnswer" as const,
    );
    if (read._tag === "Err") return read;
    if (response.value.status >= 300) return err(parsePublishingRefusal(read.value) ?? "noAnswer");
    const parsed = parse(read.value);
    return parsed === undefined ? err("noAnswer") : ok(parsed);
  };

  const taken = (
    answer: Result<PublishingBody, PublishingFailed>,
  ): Result<void, PublishingFailed> => {
    if (answer._tag === "Err") return answer;
    become(answer.value);
    return ok(undefined);
  };

  return {
    getSnapshot: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: async () => {
      const asked = request("GET", publishingPaths.state(vault));
      const response = await asked;
      // A server from before publishing, or a sign-in that may not use it.
      if (response._tag === "Ok" && [403, 404].includes(response.value.status)) become(undefined);
      else taken(await answered(asked, parsePublishingBody));
    },
    setToken: async (body) =>
      taken(
        await answered(request("PUT", publishingPaths.token(vault), body), parsePublishingBody),
      ),
    deleteToken: async () =>
      taken(
        await answered(request("DELETE", publishingPaths.token(vault)), () => ({ token: null })),
      ),
    publish: (path, body) =>
      answered(request("POST", publishingPaths.publish(vault, path), body), parsePublishedBody),
  };
};
