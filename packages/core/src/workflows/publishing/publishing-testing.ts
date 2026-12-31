// Publishing (發布) in memory: a vault on a server that publishes, a device
// with its notes open, and what the person does there. The repo, the site and
// the notes are made up.
import { linkedFilesOfPaths } from "../../core/links/index.ts";
import { asGitBlob, noPublishing, type PublishingSettings } from "../../core/publishing/index.ts";
import { createAutosave, createAutosaveGroup } from "../../core/saving/index.ts";
import { createManualClock } from "../../core/saving/manual-clock.ts";
import {
  emptySettingsFile,
  parseSettingsFile,
  settingsPath,
  writeSettingsFile,
} from "../../core/settings/index.ts";
import { localDay } from "../../core/tasks/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import { type ImageContent, publicationOf } from "../../editor/core/index.ts";
import { err, ok, panic, type Result } from "../../lib/result/index.ts";
import { sha256Hex } from "../../lib/sha256/index.ts";
import { decodeUtf8, encodeUtf8 } from "../../lib/utf8/index.ts";
import { createMemoryServerVault, type ServerVersion } from "../../sync/index.ts";
import type { Publisher, PublishingFailed, PublishingShown } from "../../sync/publisher.ts";
import {
  parsePublishedBody,
  parsePublishingBody,
  parsePublishingRefusal,
} from "../../sync/publishing-http.ts";
import type { RemoteFiles } from "../../sync/remote-sync.ts";
import type { OpenNoteText, OpenNoteTexts } from "../open-files.ts";
import { done } from "../turns-testing.ts";
import { type FakePublishing, fakePublishing } from "./fake-publishing.ts";
import { createPublishFlow, type Draft, type PublishingSettingsNow } from "./publish-flow.ts";
import type { PublishingNews } from "./publishing-news.ts";
import type { GitBlobOf } from "./standings.ts";

export const REPO = "example-user/site";
export const NOTE = "寫作/貓.md";
export const PLACE = "src/posts/2026/2026-12-23_cat/content.md";
export const ADDRESS = "https://blog.example/posts/2026-12-23_cat";

/** All that there is to set, with one property of each kind. */
export const SET_UP: PublishingSettings = {
  ...noPublishing,
  repo: REPO,
  branch: "main",
  path: "src/posts/{year}/{date}_{name}/content.md",
  url: "https://blog.example/posts/{date}_{name}",
  properties: [
    { name: "title", from: "typed", value: "{title}", optional: false, list: false, unknown: {} },
    { name: "date", from: "auto", value: "{date}", list: false, unknown: {} },
    { name: "categories", from: "choice", options: ["tech", "life"], list: true, unknown: {} },
  ],
};

/** Stands for git's own hash (SHA-1), which `core` has no code for: it tells texts apart as well. */
const gitBlobOf: GitBlobOf = async (text) => sha256Hex(asGitBlob(text));

const NO_ANSWER: PublishingFailed = { why: "noAnswer", unfinished: true };

/** What `publishing` does with the notes of `server`, asked and answered as over HTTP: what cannot be read is no answer. */
const publisherOn = (
  publishing: FakePublishing,
  server: ReturnType<typeof createMemoryServerVault>,
): Publisher => {
  const listeners = new Set<() => void>();
  let shown: PublishingShown = {
    ...{ token: undefined, updates: undefined, unpublishes: undefined },
    articles: new Map(),
  };
  const become = (next: Partial<PublishingShown>) => {
    shown = { ...shown, ...next };
    for (const listener of listeners) listener();
  };
  const ask = async <T>(
    asked: string,
    path: NotePath | undefined,
    body: object | undefined,
    parse: (raw: unknown) => T | undefined,
  ): Promise<Result<T, PublishingFailed>> => {
    const answer = await publishing.answer(
      asked,
      server,
      path === undefined ? err(undefined) : ok(path),
      body,
    );
    if (typeof answer !== "string" && !("problem" in answer)) {
      const parsed = parse(answer);
      return parsed === undefined ? err(NO_ANSWER) : ok(parsed);
    }
    const refused = parsePublishingRefusal({
      error: "not_published",
      ...(typeof answer === "string" ? { problem: answer } : answer),
    });
    if (refused === undefined) return err(NO_ANSWER);
    const { problem, ...about } = refused;
    return err({ why: problem, ...about });
  };
  return {
    getSnapshot: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: async (note) => {
      const answer = await ask("GET publishing", note, undefined, parsePublishingBody);
      if (answer._tag === "Err") return undefined;
      const { token, article, unfinished = false } = answer.value;
      const { updates = false, unpublishes = false } = answer.value;
      const articles =
        article === undefined ? shown.articles : new Map(shown.articles).set(article.to, article);
      become({ token, updates, unpublishes, articles });
      return { unfinished, article };
    },
    publish: (path, body) => ask("POST publish", path, body, parsePublishedBody),
    unpublish: async (path, body) => {
      const answer = await ask("POST unpublish", path, body, parsePublishedBody);
      const at = answer._tag === "Ok" ? answer.value.unpublished : undefined;
      if (at !== undefined) {
        become({ articles: new Map([...shown.articles].filter(([to]) => to !== at)) });
      }
      return answer;
    },
  };
};

/** The value of `result`, which is never an error here: `what` went wrong otherwise. */
const valueOf = <T>(result: Result<T, unknown>, what: string): T =>
  result._tag === "Ok" ? result.value : panic(what, result.error);

type NewsOf<Tag extends PublishingNews["_tag"]> = Extract<PublishingNews, { readonly _tag: Tag }>;

/**
 * A device with the note at `at` open, of a vault with `files` on a server
 * that publishes: what is typed is saved a second later, sent at once, and what the
 * server has is taken in as it changes there. Its clock moves only when told.
 */
export const openPublishing = async (
  files: Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>,
  { at = NOTE }: { readonly at?: string } = {},
) => {
  const server = createMemoryServerVault({
    files: {
      [settingsPath]: writeSettingsFile({ ...emptySettingsFile, publishing: SET_UP }),
      ...files,
    },
  });
  const publishing = fakePublishing(gitBlobOf, { repo: REPO });
  const source = publisherOn(publishing, server);
  const clock = createManualClock(new Date(2026, 11, 23, 9, 5));
  const path = notePath(at);

  const read = async (file: NotePath) => {
    const found = await server.read(file);
    if (found._tag === "Err") return undefined;
    const text = decodeUtf8(found.value.content);
    return { ...found.value, text: text._tag === "Ok" ? text.value : "" };
  };
  const textOf = async (file: NotePath | string = path) =>
    (await read(notePath(file)))?.text ?? panic("no such file");
  const hear = (listeners: ReadonlySet<() => void>) => {
    for (const listener of listeners) listener();
  };

  // What this device and the server have alike, and what waits to be sent.
  const waiting = new Set<NotePath>();
  const remoteListeners = new Set<() => void>();
  let takesWrites = true;
  let sends = true;
  let syncing = false;
  let listed: ReadonlyMap<NotePath, string> = new Map();
  const list = async () => {
    const { entries } = valueOf(await server.list(), "not listed");
    listed = new Map(
      entries.flatMap((entry) => (entry.kind === "file" ? [[entry.path, entry.hash]] : [])),
    );
  };
  await list();
  const remote: RemoteFiles = {
    online: () => true,
    waits: (file) => waiting.has(file),
    syncing: () => syncing,
    hashesNow: () => {
      const hashes = listed;
      return (file) => (waiting.has(file) ? undefined : hashes.get(file));
    },
    subscribe: (listener) => {
      remoteListeners.add(listener);
      return () => remoteListeners.delete(listener);
    },
  };

  // The notes open here.
  type Open = OpenNoteText & {
    readonly type: (text: string) => void;
    readonly send: () => Promise<void>;
    readonly takeIn: () => Promise<void>;
  };
  const autosaves = createAutosaveGroup();
  const notes = new Map<NotePath, Open>();
  const noteListeners = new Set<() => void>();
  const openNotes: OpenNoteTexts = {
    get: (file) => notes.get(file),
    subscribe: (listener) => {
      noteListeners.add(listener);
      return () => noteListeners.delete(listener);
    },
  };
  const open = async (file: NotePath) => {
    const found = (await read(file)) ?? panic("there is no note to open");
    let { text } = found;
    let written: { readonly text: string; readonly version: ServerVersion } = found;
    let gone = false;
    let toSend: string | undefined;
    const send = async () => {
      if (toSend === undefined || !sends) return;
      const content = toSend;
      syncing = true;
      hear(remoteListeners);
      const { version } = valueOf(
        await server.write(file, encodeUtf8(content), written.version),
        "changed on both sides, which nothing here merges",
      );
      written = { text: content, version };
      toSend = undefined;
      waiting.delete(file);
      await list();
      syncing = false;
      hear(remoteListeners);
    };
    const autosave = createAutosave({
      clock,
      write: async () => {
        if (!takesWrites) return false;
        toSend = text;
        waiting.add(file);
        void send();
        return true;
      },
    });
    autosaves.track(autosave);
    notes.set(file, {
      text: () => text,
      pending: autosave.pending,
      isMade: () => true,
      isGone: () => gone,
      type: (next) => {
        text = next;
        autosave.changed();
        hear(noteListeners);
      },
      send,
      takeIn: async () => {
        const now = await read(file);
        if (now !== undefined && (text !== written.text || toSend !== undefined)) return;
        gone = now === undefined;
        if (now !== undefined) {
          written = now;
          text = now.text;
        }
        hear(noteListeners);
      },
    });
    hear(noteListeners);
  };
  await open(path);
  await server.subscribe(valueOf(await server.list(), "not listed").cursor, {
    changes: () =>
      void list().then(async () => {
        for (const note of notes.values()) await note.takeIn();
        hear(remoteListeners);
      }),
    lost: () => undefined,
  });

  // The flow.
  let settings: PublishingSettingsNow = { publishing: noPublishing, off: { _tag: "NotRead" } };
  const told: PublishingNews[] = [];
  const opened: string[] = [];
  const flow = createPublishFlow({
    ...{ source, remote, autosaves, openNotes, clock },
    settings: {
      getSnapshot: () => settings,
      read: async () => {
        const file = valueOf(parseSettingsFile(await textOf(settingsPath)), "no settings");
        settings = { publishing: file.publishing, off: undefined };
      },
    },
    tell: (news) => told.push(news),
    openNote: (file) => {
      opened.push(file);
      // One that is not there any more does not open.
      if (listed.has(file)) void open(file);
    },
    openSettings: () => opened.push("settings"),
  });
  const leave = flow.enter();
  flow.nowAt(path);

  const screen = () => flow.getSnapshot().screen;
  const linkedFiles = () => linkedFilesOfPaths([...listed.keys()]);
  /** What the publish screen shows, and what its button sends: the note as it is now, with the images as they are here. */
  const seen = async (draft: Draft) => {
    const { path: shown, article } = screen() ?? panic("the publish screen is not open");
    const images = new Map<NotePath, ImageContent>();
    for (const [file, hash] of listed) {
      const image = await server.read(file);
      if (image._tag === "Ok") images.set(file, { hash, size: image.value.content.byteLength });
    }
    const text = openNotes.get(shown)?.text() ?? panic("the note is not open");
    const day = localDay(clock.now());
    const publication = publicationOf({
      ...{ path: shown, text, article, day, name: draft.name, answers: draft.answers },
      ...{ settings: settings.publishing, files: linkedFiles() },
      content: (image) => images.get(image),
    });
    return {
      publication,
      /** Presses 發布, or 更新. */
      send: async () => {
        if (publication.obstacles.length > 0) {
          panic("the button is off", publication.obstacles);
        }
        flow.screenClosed();
        void flow.send({
          ...{ path: shown, article, draft },
          body: {
            ...{ day, name: draft.name, hash: publication.hash },
            answers: Object.fromEntries(draft.answers),
            ...(article === undefined ? {} : { update: {} }),
          },
          images: publication.images.map((image) => image.path),
        });
        await done();
      },
    };
  };

  /** The last told, which is of this kind. */
  const lastNews = <Tag extends PublishingNews["_tag"]>(tag: Tag): NewsOf<Tag> => {
    const last = told.at(-1);
    const isIt = (one: PublishingNews | undefined): one is NewsOf<Tag> => one?._tag === tag;
    return isIt(last) ? last : panic(`it told ${last?._tag ?? "nothing"} last, not ${tag}`, last);
  };
  const phone = server.asDevice("手機");
  const start = async () => {
    void flow.start(path);
    await done();
  };

  return {
    ...{ server, publishing, source, flow, clock, openNotes, remote, linkedFiles, gitBlobOf },
    ...{ phone, textOf, told, lastNews, screen, seen, start, leave },
    settings: () => settings,
    /** What it had the app open: notes by their paths, and the settings. */
    opened,
    /** Chooses 發布… or 更新…, fills in the name, and presses the button. */
    publish: async (name = "cat") => {
      await start();
      await (await seen({ name, answers: new Map() })).send();
    },
    /** Presses the button of what was told last that has it done again. */
    tryAgain: async () => {
      const last = told.at(-1);
      const isAgain = last?._tag === "NotDone" || last?._tag === "CannotAsk";
      const again = isAgain ? last.tryAgain : undefined;
      (again ?? panic("there is nothing to try again", last))();
      await done();
    },
    /** Chooses 取消發布…. */
    takeDown: async () => {
      void flow.takeDown(path);
      await done();
    },
    /** Presses 取消發布 in the question. */
    agree: async () => {
      const takingDown = flow.getSnapshot().takingDown ?? panic("it is not asked");
      const { state } = takingDown.removal ?? panic("there is nothing to agree to yet");
      flow.takingDownClosed();
      void flow.agreedTakingDown(takingDown, state);
      await done();
    },
    /** Presses 蓋掉 in the question. */
    overwrite: async () => {
      const asking = flow.getSnapshot().asking ?? panic("it is not asked");
      flow.askingClosed();
      void flow.overwrite(asking);
      await done();
    },
    /** The note says `text` from now on, as typed here. */
    type: (text: string) => (notes.get(path) ?? panic("the note is not open")).type(text),
    /** The person leaves the note, which is not open any more. */
    close: () => {
      notes.delete(path);
      hear(noteListeners);
    },
    /** Whether what is typed can be saved, from now on. */
    takeWrites: (takes: boolean) => {
      takesWrites = takes;
    },
    /** Whether what is saved goes to the server, from now on; what waits goes at once. */
    send: async (on: boolean) => {
      sends = on;
      if (on) for (const note of notes.values()) await note.send();
      await done();
    },
    /** The file at `file` waits here to be sent, whatever comes: the server does not take it. */
    neverSent: (file: string) => waiting.add(notePath(file)),
    /** Writes `text` to `file` on another device. */
    writeElsewhere: async (text: string | Uint8Array<ArrayBuffer>, file: string = path) => {
      const now = (await read(notePath(file))) ?? panic("no such file");
      const content = typeof text === "string" ? encodeUtf8(text) : text;
      valueOf(await phone.write(notePath(file), content, now.version), "not written");
      await done();
    },
    /** Lets `ms` go by, and what comes due in it be done. */
    wait: async (ms: number) => {
      clock.advance(ms);
      await done();
    },
  };
};

/** What the site shows of the published note, and what only the note has. */
export const SHOWN = "title: 貓\ndate: 2026-12-20\ncategories:\n  - life\n";
const OWN = `published: ${ADDRESS}\npublished_to: ${PLACE}\n`;
export const noteWith = (body: string, shown = SHOWN) => `---\n${shown}${OWN}---\n# 貓\n\n${body}`;
export const articleWith = (body: string, shown = SHOWN) => `---\n${shown}---\n\n${body}`;
export const WAS = "牠叫小黑。\n";
export const IS = "牠叫小白。\n";

/** `openPublishing` with a note at `at` whose article was sent when it said `sent`, and that says `now`; `images`, those sent with it, each as its hash. */
export const openPublished = async ({
  now = IS,
  sent = WAS,
  at = NOTE,
  files = {},
  images = {},
}: {
  readonly now?: string;
  readonly sent?: string;
  readonly at?: string;
  readonly files?: Parameters<typeof openPublishing>[0];
  readonly images?: Readonly<Record<string, string>>;
} = {}) => {
  const all = await openPublishing({ [at]: noteWith(now), ...files }, { at });
  const first = { day: "2026-12-20", name: "cat" };
  await all.publishing.sentBefore({ [PLACE]: articleWith(sent), ...images }, first);
  return all;
};
