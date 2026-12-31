import type { NotePath } from "../../core/vault/index.ts";
import type { PublishedBody } from "../../sync/publishing-http.ts";
import type { NotPublished } from "./publish-note.ts";

/** What goes on with a note, while the server does it. */
export type Doing =
  | "publishing"
  | "publishingImages"
  | "updating"
  | "updatingImages"
  | "unpublishing";

/**
 * What came of publishing (發布), updating (更新) or taking down (取消發布) an
 * article, for the person to be told of: the last is all there is to tell. The
 * app says it in words, and has its buttons run what comes with it here. What
 * can be run is left out once nobody is there to see what that opens.
 */
export type PublishingNews =
  /** What was told before is over. */
  | { readonly _tag: "Over" }
  /** This goes on, until something else is told. */
  | { readonly _tag: "UnderWay"; readonly path: NotePath; readonly doing: Doing }
  /** The article is on the site, or was already: `outcome` tells. */
  | {
      readonly _tag: "Published";
      readonly path: NotePath;
      readonly isUpdate: boolean;
      readonly outcome: PublishedBody;
    }
  /** It was taken down. */
  | { readonly _tag: "Unpublished"; readonly path: NotePath; readonly outcome: PublishedBody }
  /** The note is not there any more, and nothing was sent. */
  | { readonly _tag: "NoteGone" }
  /** The server is from before articles could be updated. */
  | { readonly _tag: "CannotUpdate" }
  /** The server did not say how the note stands. */
  | { readonly _tag: "CannotAsk"; readonly tryAgain: (() => void) | undefined }
  /** It was not done, or that is not known: `failed` tells why. */
  | {
      readonly _tag: "NotDone";
      readonly path: NotePath;
      /** Whether the article was to be taken down, not published or updated. */
      readonly isDown: boolean;
      readonly failed: NotPublished;
      readonly tryAgain: (() => void) | undefined;
    }
  /** There is something to ask the person first, who is at another note by now: `ask` does. */
  | {
      readonly _tag: "ToBeAsked";
      readonly path: NotePath;
      /** What changed: the article in the repo, which is to be written over, or the folder that is to go. */
      readonly changed: "article" | "folder";
      readonly ask: (() => void) | undefined;
    };
