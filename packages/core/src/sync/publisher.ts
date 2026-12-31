// A Kushi server that publishes (發布) a vault's notes, as the app asks it to:
// what it says of how things stand, and what comes of asking.
import type { ChangedElsewhere, Removal } from "../core/publishing/index.ts";
import type { NotePath } from "../core/vault/index.ts";
import type { AsyncResult } from "../lib/result/index.ts";
import type {
  ArticleBody,
  PublishBody,
  PublishedBody,
  PublishingProblem,
  StoredToken,
  UnpublishBody,
} from "./publishing-http.ts";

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

/** What publishing, updating and taking down a note asks the server of its vault. */
export type Publisher = {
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
};
