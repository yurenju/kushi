// Publishing (發布) a note, updating (更新) its article and taking that down
// (取消發布), from what the person chooses to what came of it. The app shows
// what is open now (`PublishFlowState`) and says what is told (`PublishingNews`).
import {
  type ChangedElsewhere,
  isSameRepo,
  isSetUp,
  type PublishingSettings,
  type Removal,
} from "../../core/publishing/index.ts";
import type { AutosaveGroup, Clock } from "../../core/saving/index.ts";
import { localDay } from "../../core/tasks/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import { type PublishedArticle, type PublishedAt, publishedAt } from "../../editor/core/index.ts";
import { match, panic } from "../../lib/result/index.ts";
import type { Publisher, PublishingShown } from "../../sync/publisher.ts";
import type { PublishBody, PublishedBody } from "../../sync/publishing-http.ts";
import type { RemoteFiles } from "../../sync/remote-sync.ts";
import type { OpenNoteText, OpenNoteTexts } from "../open-files.ts";
import { type NotPublished, onceSent } from "./publish-note.ts";
import type { Doing, PublishingNews } from "./publishing-news.ts";

/** How long a note may take to open. */
const OPENS_WITHIN_MS = 10_000;

/** What was filled in on the publish screen: the English name, and the properties typed or chosen. */
export type Draft = { readonly name: string; readonly answers: ReadonlyMap<string, string> };

/** The publish screen (發布畫面), open for the note at `path`. */
export type PublishScreen = {
  readonly path: NotePath;
  /** The article to update, as the server knows it; undefined to publish the note for the first time. */
  readonly article: PublishedArticle | undefined;
};

/** What is sent of the note at `path`: what the person saw, and filled in. */
export type Sending = {
  readonly path: NotePath;
  readonly body: PublishBody;
  readonly draft: Draft;
  readonly images: readonly NotePath[];
  /** The article it is to update, as it was then; undefined for the first time. */
  readonly article: PublishedArticle | undefined;
};

/** What waits for the person to agree that it writes over a change made elsewhere. */
export type Overwriting = Sending & { readonly changed: ChangedElsewhere };

/** An article to take down (取消發布), as the person is asked about it. */
export type TakingDown = {
  readonly path: NotePath;
  /** Its address, when that was asked for. */
  readonly url: PublishedAt["url"];
  /** What would go with it; undefined while it is looked for. */
  readonly removal: Removal | undefined;
  /** It was agreed to, and what would go is another since. */
  readonly again: boolean;
};

/** What the vault's settings say of publishing; `off`, why that is not known now. */
export type PublishingSettingsNow = {
  readonly publishing: PublishingSettings;
  readonly off: { readonly _tag: string } | undefined;
};

/** What is open and goes on now. */
export type PublishFlowState = {
  readonly screen: PublishScreen | undefined;
  readonly asking: Overwriting | undefined;
  readonly takingDown: TakingDown | undefined;
  /** The notes being published now, or whose articles are updated or taken down. */
  readonly underWay: ReadonlySet<NotePath>;
  /** What was filled in for each note, kept until it is published. */
  readonly drafts: ReadonlyMap<NotePath, Draft>;
};

export type PublishFlow = {
  /** The vault is on screen, until what this gives is called: nothing told after that can be answered. */
  readonly enter: () => () => void;
  /** The person is at the note at `path`, or at none. */
  readonly nowAt: (path: NotePath | undefined) => void;
  /** The same until something of it changes. */
  readonly getSnapshot: () => PublishFlowState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Opens the publish screen for the note open at `path`, to publish or to update it; the settings, where they do not say enough. */
  readonly start: (path: NotePath) => Promise<void>;
  /** The publish screen closed, whatever was chosen. */
  readonly screenClosed: () => void;
  /** Publishes or updates what was seen on the publish screen, or what is agreed to be written over. */
  readonly send: (sending: Sending) => Promise<void>;
  /** The question whether to write over a change closed, whatever was chosen. */
  readonly askingClosed: () => void;
  /** Writes over the change that was asked about: the person agreed to lose what it tells. */
  readonly overwrite: (asking: Overwriting) => Promise<void>;
  /** Asks whether to take the article of the note open at `path` down (取消發布), telling what goes with it. */
  readonly takeDown: (path: NotePath) => Promise<void>;
  /** The question whether to take an article down closed, whatever was chosen. */
  readonly takingDownClosed: () => void;
  /** Takes it down: the person agreed to lose what `agreed`, the `state` of the folder, tells. */
  readonly agreedTakingDown: (it: TakingDown, agreed: string) => Promise<void>;
};

/** Whether what was sent of an article is another in `now` than in `before`; undefined: it was not published. */
const isSentSince = (before: PublishedArticle | undefined, now: PublishedArticle): boolean => {
  const sent = ({ files }: PublishedArticle) =>
    JSON.stringify(files?.map(({ path, blob }) => [path, blob]));
  return before === undefined || sent(before) !== sent(now);
};

/** Whether all is set that publishing a note takes. */
const isReady = (settings: PublishingSettingsNow, { token }: PublishingShown): boolean =>
  settings.off === undefined &&
  isSetUp(settings.publishing) &&
  token !== null &&
  token !== undefined &&
  isSameRepo(token.repo, settings.publishing.repo);

/**
 * Publishing for the notes of a vault, which goes on while the person writes
 * or leaves the note. Without a `source`, a vault whose server does not
 * publish, or that has none, starting does nothing.
 */
export const createPublishFlow = (using: {
  readonly source: Publisher | undefined;
  readonly remote: RemoteFiles | undefined;
  readonly autosaves: AutosaveGroup;
  readonly openNotes: OpenNoteTexts;
  readonly clock: Clock;
  readonly settings: {
    readonly read: () => Promise<void>;
    readonly getSnapshot: () => PublishingSettingsNow;
  };
  readonly tell: (news: PublishingNews) => void;
  /** Opens the note at `path`, which was left. */
  readonly openNote: (path: NotePath) => void;
  /** Opens the settings, where publishing is set up. */
  readonly openSettings: () => void;
}): PublishFlow => {
  const { source, remote, autosaves, openNotes, clock, settings, tell } = using;
  let state: PublishFlowState = {
    ...{ screen: undefined, asking: undefined, takingDown: undefined },
    ...{ underWay: new Set(), drafts: new Map() },
  };
  const listeners = new Set<() => void>();
  const become = (next: Partial<PublishFlowState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  /** Whether the vault is on screen: what can be opened there is of no use once it is not. */
  let isShown = false;
  /** The note the person is at. */
  let noteInUse: NotePath | undefined;

  /** The notes sent with nobody told how it ended, each with its article before that: it may be all done by now. */
  const unheard = new Map<NotePath, PublishedArticle | undefined>();

  /** The note at `path`, opened when it was left meanwhile; undefined when it does not open. */
  const opened = (path: NotePath) => {
    if (openNotes.get(path) === undefined) using.openNote(path);
    return new Promise<OpenNoteText | undefined>((resolve) => {
      const look = () => {
        const note = openNotes.get(path);
        if (note !== undefined) end(note);
      };
      const end = (note: OpenNoteText | undefined) => {
        stop();
        cancel();
        resolve(note);
      };
      const stop = openNotes.subscribe(look);
      const cancel = clock.after(OPENS_WITHIN_MS, () => end(undefined));
      look();
    });
  };

  const start = async (path: NotePath): Promise<void> => {
    if (source === undefined) return;
    tell({ _tag: "Over" });
    const [asked] = await Promise.all([source.read(path), settings.read()]);
    const article = asked?.article;
    if (asked?.unfinished === true) {
      // Whatever the note says by now, it is what was sent then that is completed.
      const nothing = { day: localDay(clock.now()), name: "", answers: {}, hash: "" };
      const isUpdate = article !== undefined;
      const body = { ...nothing, ...(isUpdate ? { update: {} } : {}) };
      const outcome = await run(path, isUpdate ? "updating" : "publishing", () =>
        source.publish(path, body),
      );
      if (outcome._tag === "Err" && outcome.error.unfinished) unheard.set(path, article);
      else unheard.delete(path);
      if (outcome._tag === "Ok") {
        done(path, isUpdate, outcome.value);
        return;
      }
      if (outcome.error.why !== "outdated") {
        failed(path, outcome.error);
        return;
      }
      // It came to nothing.
      tell({ _tag: "Over" });
    }
    if (asked !== undefined && unheard.has(path)) {
      const before = unheard.get(path);
      unheard.delete(path);
      if (article !== undefined && isSentSince(before, article)) {
        const url = publishedAt(openNotes.get(path)?.text() ?? "")?.url ?? "";
        done(path, before !== undefined, { url, earlier: true, written: true });
        return;
      }
    }
    const note = await opened(path);
    const shown = source.getSnapshot();
    if (shown === undefined) return;
    if (note === undefined) {
      tell({ _tag: "NoteGone" });
      return;
    }
    const at = publishedAt(note.text());
    if (shown.token === undefined) cannotAsk(path);
    else if (at !== undefined && shown.updates !== true) tell({ _tag: "CannotUpdate" });
    else if (!isReady(settings.getSnapshot(), shown)) using.openSettings();
    else if (asked === undefined) cannotAsk(path);
    else if (at === undefined) become({ screen: { path, article: undefined } });
    // The server has not got what the note says of it.
    else if (article?.to !== at.to) failed(path, { why: "notOnServer", unfinished: false });
    else become({ screen: { path, article } });
  };

  /** The question that waits for what would go; undefined once it is closed. */
  let looking: TakingDown | undefined;

  const takeDown = async (path: NotePath): Promise<void> => {
    if (source === undefined) return;
    tell({ _tag: "Over" });
    const { url } = publishedAt(openNotes.get(path)?.text() ?? "") ?? {};
    const asked: TakingDown = { path, url, removal: undefined, again: false };
    looking = asked;
    become({ takingDown: asked });
    const outcome = await source.unpublish(path, {});
    // Closed meanwhile, it stays so, and only what was done is told: an earlier try is completed.
    const isOpen = looking === asked;
    if (!isOpen && outcome._tag === "Err") return;
    const removal = outcome._tag === "Err" ? outcome.error.removal : undefined;
    if (isOpen) become({ takingDown: removal && { ...asked, removal } });
    if (removal !== undefined) return;
    match(outcome, {
      Ok: ({ value }) => done(path, false, value),
      Err: ({ error }) => {
        if (error.why === "noAnswer") cannotAsk(path, takeDown);
        else failed(path, error, takeDown);
      },
    });
  };

  const agreedTakingDown = async ({ path, url }: TakingDown, agreed: string): Promise<void> => {
    if (remote === undefined || source === undefined) return panic("unpublished with no server");
    const outcome = await run(path, "unpublishing", () =>
      onceSent({ path }, () => source.unpublish(path, { agreed }), {
        ...{ remote, autosaves, openNotes, clock },
      }),
    );
    match(outcome, {
      Ok: ({ value }) => done(path, false, value),
      Err: ({ error }) => {
        const { removal } = error;
        if (removal === undefined) failed(path, error, takeDown);
        else {
          askOver(path, "folder", () =>
            become({ takingDown: { path, url, removal, again: true } }),
          );
        }
      },
    });
  };

  /** Asks about the note at `path`, or while the person is at another, tells that there is something to ask. */
  const askOver = (path: NotePath, changed: "article" | "folder", asks: () => void) => {
    const ask = () => {
      tell({ _tag: "Over" });
      asks();
    };
    if (isShown && noteInUse === path) {
      ask();
      return;
    }
    // Over another note, it would come between the person and what is typed there.
    tell({ _tag: "ToBeAsked", path, changed, ask: isShown ? ask : undefined });
  };

  const tryAgain = (path: NotePath, act: typeof start) =>
    isShown ? () => void act(path) : undefined;

  /** The server did not say how the note stands. */
  const cannotAsk = (path: NotePath, act = start) =>
    tell({ _tag: "CannotAsk", tryAgain: tryAgain(path, act) });

  /** Tells why it was not done, with `act` to do it again. */
  const failed = (path: NotePath, why: NotPublished, act = start) =>
    tell({
      _tag: "NotDone",
      ...{ path, isDown: act === takeDown, failed: why, tryAgain: tryAgain(path, act) },
    });

  const done = (path: NotePath, isUpdate: boolean, outcome: PublishedBody) => {
    // What was last sent is another by now.
    void source?.read(path);
    become({ drafts: new Map([...state.drafts].filter(([each]) => each !== path)) });
    tell(
      outcome.unpublished === undefined
        ? { _tag: "Published", path, isUpdate, outcome }
        : { _tag: "Unpublished", path, outcome },
    );
  };

  /** Does `act`, which does with the note at `path` what `doing` says, and tells so while it goes on. */
  const run = async <Outcome>(
    path: NotePath,
    doing: Doing,
    act: () => Promise<Outcome>,
  ): Promise<Outcome> => {
    become({ underWay: new Set(state.underWay).add(path) });
    tell({ _tag: "UnderWay", path, doing });
    const outcome = await act();
    become({ underWay: new Set([...state.underWay].filter((each) => each !== path)) });
    return outcome;
  };

  const send = async (sending: Sending): Promise<void> => {
    const { path, body, draft, images, article } = sending;
    const isUpdate = body.update !== undefined;
    if (remote === undefined || source === undefined) return panic("published with no server");
    become({ drafts: new Map(state.drafts).set(path, draft) });
    const doing = isUpdate ? "updating" : "publishing";
    const outcome = await run(path, images.length > 0 ? `${doing}Images` : doing, () =>
      onceSent({ path, images }, () => source.publish(path, body), {
        ...{ remote, autosaves, openNotes, clock },
      }),
    );
    if (outcome._tag === "Err" && outcome.error.unfinished) unheard.set(path, article);
    else unheard.delete(path);
    match(outcome, {
      Ok: ({ value }) => done(path, isUpdate, value),
      Err: ({ error }) => {
        if (error.changed === undefined || !isShown) {
          failed(path, error);
          return;
        }
        const { changed } = error;
        askOver(path, "article", () => become({ asking: { ...sending, changed } }));
      },
    });
  };

  return {
    enter: () => {
      isShown = true;
      return () => {
        isShown = false;
      };
    },
    nowAt: (path) => {
      noteInUse = path;
    },
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start,
    screenClosed: () => become({ screen: undefined }),
    send,
    askingClosed: () => become({ asking: undefined }),
    overwrite: (asking) =>
      send({ ...asking, body: { ...asking.body, update: { overwrite: asking.changed.state } } }),
    takeDown,
    takingDownClosed: () => {
      looking = undefined;
      become({ takingDown: undefined });
    },
    agreedTakingDown,
  };
};
