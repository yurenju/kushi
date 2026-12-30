// The API's routes for publishing (發布). Only an app of Kushi's own gets
// here, see `mayPublish`: what they do is public at once (ADR 0027).
import { waitUntil } from "cloudflare:workers";
import { isBranch, isRepo } from "@kushi/core/core/publishing/index.ts";
import { isDay } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { fromPromise } from "@kushi/core/lib/result/index.ts";
import type {
  PublishBody,
  PublishedInsideBody,
  PublishingBody,
  PublishingProblem,
  PublishingRefusal,
  TokenBody,
} from "@kushi/core/sync/publishing-http.ts";
import { type Credential } from "../access/access.ts";
import { badRequest } from "../api/answers.ts";
import { logPublishing } from "../diagnostics/request-log.ts";
import { isAppClient } from "../oauth/clients.ts";
import { reply } from "../reply.ts";
import type { VaultObject } from "../vault/vault-object.ts";
import { articleOf, checkToken, type NotPublished, publish, unpublish } from "./publish.ts";
import type { GitHubToken } from "./store.ts";

/** The routes below a vault that are about publishing. */
export const PUBLISHING_ROUTES: ReadonlySet<string> = new Set([
  "publishing",
  "github-token",
  "publish",
  "unpublish",
]);

/** Whether `credential` is a grant to a Kushi app: integration keys and MCP clients are none. */
export const mayPublish = (credential: Credential): boolean =>
  credential._tag === "Grant" && isAppClient(credential.auth.clientId ?? "");

const STATUS_OF: Record<PublishingProblem, number> = {
  underWay: 409,
  noToken: 409,
  anotherRepo: 409,
  tokenRefused: 422,
  noWriting: 422,
  noRepo: 422,
  noBranch: 422,
  protected: 422,
  busy: 503,
  taken: 409,
  changed: 409,
  occupied: 409,
  confirm: 409,
  notPublished: 409,
  badPlace: 422,
  otherArticles: 422,
  tooManyFiles: 422,
  lastFiles: 422,
  outdated: 409,
  noImages: 409,
  imagesFailed: 503,
  published: 409,
  obstacles: 422,
  limited: 503,
  unreachable: 503,
  unsure: 503,
};

const refuse = (
  request: Request,
  {
    problem,
    unfinished = false,
    about,
  }: Pick<NotPublished, "problem" | "about"> & Partial<Pick<NotPublished, "unfinished">>,
): Response => {
  logPublishing(request, problem);
  return reply(STATUS_OF[problem], {
    error: "not_published",
    problem,
    ...about,
    ...(unfinished ? { unfinished } : {}),
  } satisfies PublishingRefusal);
};

const bodyOf = async (request: Request): Promise<Record<string, unknown>> => {
  const body = await fromPromise(
    () => request.json<unknown>(),
    () => undefined,
  );
  return body._tag === "Ok" && isRecord(body.value) ? body.value : {};
};

/** A token as GitHub gives them: one word, which can go into a header. */
const isToken = (raw: unknown): raw is string =>
  typeof raw === "string" && /^[\x21-\x7e]{1,500}$/.test(raw);

const tokenBody = ({ repo, branch, token }: Record<string, unknown>): TokenBody | undefined =>
  typeof repo === "string" &&
  isRepo(repo) &&
  typeof branch === "string" &&
  isBranch(branch) &&
  isToken(token)
    ? { repo, branch, token }
    : undefined;

const publishBody = (raw: Record<string, unknown>): PublishBody | undefined => {
  const { day, name, answers, hash, update } = raw;
  if (typeof day !== "string" || !isDay(day) || typeof name !== "string") return undefined;
  if (typeof hash !== "string" || !isRecord(answers)) return undefined;
  const texts = Object.entries(answers).flatMap(([property, answer]) =>
    typeof answer === "string" ? [[property, answer] as const] : [],
  );
  const overwrite = isRecord(update) ? update["overwrite"] : undefined;
  return {
    ...{ day, name, answers: Object.fromEntries(texts), hash },
    ...(isRecord(update) ? { update: typeof overwrite === "string" ? { overwrite } : {} } : {}),
  };
};

/** What an app may know of the token: never the token. */
const shown = (token: GitHubToken | undefined): PublishingBody => ({
  updates: true,
  unpublishes: true,
  token:
    token === undefined
      ? null
      : {
          repo: token.repo,
          ...(token.expires === undefined ? {} : { expires: token.expires }),
        },
});

/** Answers `route`, one of `PUBLISHING_ROUTES`, for `actor`; `note` is what `?path=` names. */
export const publishingResponse = async (
  request: Request,
  route: string,
  vault: DurableObjectStub<VaultObject>,
  note: NotePath | undefined,
  actor: string,
): Promise<Response> => {
  switch (`${request.method} ${route}`) {
    case "GET publishing": {
      if (new URL(request.url).searchParams.get("inside") === "true") {
        if (note === undefined) return badRequest("`path` is not a path in a vault.");
        const published = await vault.publishedInside(note);
        return reply(200, { published } satisfies PublishedInsideBody);
      }
      const unfinished = note !== undefined && (await vault.isPublishingUnfinished(note));
      const article = note === undefined ? undefined : await articleOf(vault, note);
      // Told of no article, the app would take the note for one that is not here yet.
      if (article === "unknown") return reply(503, { error: "article_unknown" });
      return reply(200, {
        ...shown(await vault.gitHubToken()),
        ...(article === undefined ? {} : { article }),
        ...(unfinished ? { unfinished } : {}),
      } satisfies PublishingBody);
    }
    case "PUT github-token": {
      const body = tokenBody(await bodyOf(request));
      if (body === undefined) return badRequest("A token needs `repo`, `branch` and `token`.");
      const checked = await checkToken(body.token, body.repo, body.branch);
      if (checked._tag === "Err") return refuse(request, checked.error);
      await vault.setGitHubToken(checked.value);
      logPublishing(request, "ok");
      return reply(200, shown(checked.value));
    }
    case "DELETE github-token":
      await vault.setGitHubToken(undefined);
      return new Response(null, { status: 204 });
    case "POST publish":
    case "POST unpublish": {
      const raw = await bodyOf(request);
      if (note === undefined) return badRequest("`path` is not a path in a vault.");
      const body = route === "publish" ? publishBody(raw) : undefined;
      if (route === "publish" && body === undefined)
        return badRequest("Publishing needs `day`, `name`, `answers` and `hash`.");
      const { agreed } = raw;
      const published =
        body === undefined
          ? unpublish(vault, note, typeof agreed === "string" ? { agreed } : {}, actor)
          : publish(vault, note, body, actor);
      // The one who asked may be gone before GitHub is done.
      waitUntil(published);
      const outcome = await published;
      if (outcome._tag === "Err") return refuse(request, outcome.error);
      logPublishing(request, "ok");
      return reply(200, outcome.value);
    }
    default:
      return reply(405, { error: "method_not_allowed" });
  }
};
