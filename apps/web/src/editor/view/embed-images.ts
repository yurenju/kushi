import {
  type LinkedFiles,
  markdownDestinationPath,
  percentDecoded,
  resolveLink,
  resolveMarkdownDestination,
} from "@kushi/core/core/links/index.ts";
import {
  imageMimeTypeOf,
  nameOf,
  type NotePath,
  type ReadBytesError,
} from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, fromPromise, match } from "@kushi/core/lib/result/index.ts";
import type { Embed, ImageSize } from "@kushi/core/editor/core/index.ts";
import { NOTE_EMBED_CONTENT_CLASS, ownElements } from "./dom-position.ts";
import type { LinkFiles } from "./link-suggestions.ts";
import { embedOfFigure, FIGURE_CLASS } from "./render.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { editorMessages } from "./editor.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** The image is on a server that cannot be reached now, and this device has not kept it. */
export class ImageOffline {
  readonly _tag = "ImageOffline";
}

export type ReadImageError = ReadBytesError | ImageOffline;

/** Reads the bytes of a file of the vault, by its Note Path. */
export type ReadImage = (path: NotePath) => AsyncResult<Uint8Array<ArrayBuffer>, ReadImageError>;

/** What the editor needs to draw the images a note embeds. */
export type ImageSource = {
  /** The note being edited, which relative destinations start from. */
  readonly notePath: NotePath;
  /** The vault's files, which destinations are resolved against. */
  readonly files: Pick<LinkFiles, "onChange"> & {
    readonly current: () => LinkedFiles | undefined;
  };
  readonly read: ReadImage;
  /**
   * Calls `retry` when an image that could not be read while offline may be
   * there now. Returns a function that stops it. Without it, only the next
   * listing reads one again.
   */
  readonly onRetry?: (retry: () => void) => () => void;
  /**
   * Calls `listener` when an image in sight is another file of the vault from
   * now on, the embeds about to say so: it stays as it is drawn. Returns a
   * function that stops it.
   */
  readonly onRenamed?: (listener: (from: NotePath, to: NotePath) => void) => () => void;
};

/** The box that stands in for an image the embed cannot show; its text says why. */
export const FIGURE_FAILED_CLASS = "kushi-figure-failed";

/** The box that stands in for a web image not loaded until its button is pressed. */
export const FIGURE_WAITING_CLASS = "kushi-figure-waiting";

/** The button in that box. */
const FIGURE_LOAD_CLASS = "kushi-figure-load";

/** The button that loads a web image `target` is in, if it is in one; its click loads it. */
export const imageLoadButtonAt = (target: EventTarget | null): HTMLElement | undefined =>
  (target instanceof Element ? target.closest<HTMLElement>(`.${FIGURE_LOAD_CLASS}`) : null) ??
  undefined;

/** The browser could not decode the bytes as an image. */
class ImageDecodeFailed {
  readonly _tag = "ImageDecodeFailed";
  constructor(readonly cause: unknown) {}
}

/** The natural size of an image, in CSS pixels. */
type Size = { readonly width: number; readonly height: number };

/**
 * Where an image comes from: `vault:` and its Note Path, or `web:` and its
 * URL. Figures that show the same image share it by this key.
 */
type ImageKey = `vault:${string}` | `web:${string}`;

/**
 * Natural sizes of the images seen while Kushi is open, by where they come
 * from, so a redraw or a note opened again reserves each one's place before
 * it loads. Kept in memory only, never in the vault or `.kushi/`.
 */
const naturalSizes = new Map<ImageKey, Size>();

/**
 * The web images the person has asked for while Kushi is open, by URL, and
 * what to tell of another. Asking for an image sends its whole URL away,
 * and whoever wrote the note, an agent misled by what it read too, may have
 * put the text of other notes in it. So a web image is asked for only once
 * the person says so, and that says nothing of other URLs of the same site.
 * Kept in memory only.
 */
const askedFor = new Set<string>();
const onAskedFor = new Set<(url: string) => void>();

const askFor = (url: string): void => {
  if (askedFor.has(url)) return;
  askedFor.add(url);
  for (const listener of onAskedFor) listener(url);
};

/**
 * Schemes a web image may load from, as `link.ts` limits what a link opens.
 * Anything else, such as `javascript:` or `file:`, cannot be loaded.
 */
const LOADABLE_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * The size to draw an image at: the size its embed asks for, a missing
 * height following the image's own proportions, else its natural size.
 * Undefined while that needs a natural size not known yet.
 */
const drawnSizeOf = (asked: ImageSize | undefined, natural: Size | undefined): Size | undefined => {
  if (asked === undefined) return natural;
  if (asked.height !== undefined) return { width: asked.width, height: asked.height };
  if (natural === undefined) return undefined;
  return { width: asked.width, height: (asked.width * natural.height) / natural.width };
};

/**
 * Draws `image` at the size its embed asks for. Its CSS keeps it within the
 * text column, and the aspect ratio keeps a shrunk one's proportions.
 */
const sizeImage = (image: HTMLImageElement, embed: Embed) => {
  const natural = { width: image.naturalWidth, height: image.naturalHeight };
  const size = drawnSizeOf(embed.size, natural) ?? natural;
  image.width = size.width;
  image.height = Math.round(size.height);
  image.style.aspectRatio = `${size.width} / ${size.height}`;
};

/** Why a figure shows a box rather than its image. */
type Failure = "missing" | "offline" | "unloadable";

const FAILURES: Readonly<Record<Failure, Message<"file">>> = {
  missing: editorMessages.imageMissing,
  offline: editorMessages.imageOffline,
  unloadable: editorMessages.imageUnloadable,
};

/**
 * The name a box says it cannot show: the file name the embed writes, `%XX`
 * decoded in a Markdown destination; for a web image, the URL's file name,
 * else its host, else the URL as written.
 */
const nameShownFor = (embed: Embed): string => {
  if (embed.syntax === "wiki") return nameOf(embed.target);
  if (embed.syntax === "markdown") return nameOf(markdownDestinationPath(embed.target));
  const url = URL.parse(embed.target);
  if (url === null) return embed.target;
  const name = percentDecoded(nameOf(url.pathname));
  return name !== "" ? name : url.hostname !== "" ? url.hostname : embed.target;
};

/**
 * A URL to draw an image from: an object URL for a file's bytes, to revoke
 * once no figure shows it, or a web image's own; or why there is none.
 */
type Loaded =
  | { readonly _tag: "ObjectUrl"; readonly url: string }
  | { readonly _tag: "WebUrl"; readonly url: string }
  | { readonly _tag: "Failed"; readonly failure: Failure };

/**
 * A URL for one image, shared by every figure that shows it: an object URL
 * for a file's bytes, revoked once no figure shows it, or a web image's own.
 */
type SharedUrl = {
  readonly loaded: Promise<Loaded>;
  users: number;
};

/** An image to draw: where it comes from, and how to get a URL for it. */
type ImageOrigin = {
  readonly _tag: "ImageOrigin";
  readonly key: ImageKey;
  readonly open: () => Promise<Loaded>;
};

/**
 * Where the image of an embed comes from; `Waiting` before the vault is
 * listed, `NotAskedFor` for a web image the person has not asked for, or
 * `Failed` with the failure to show instead.
 */
type Origin =
  | ImageOrigin
  | { readonly _tag: "Waiting" }
  | { readonly _tag: "NotAskedFor"; readonly url: URL }
  | { readonly _tag: "Failed"; readonly failure: Failure };

/**
 * How far an image has come: `loading`; `drawn`, the image or a box saying
 * it cannot be loaded; `missing`, a box saying the file listed was not
 * there when read, and `offline`, one saying it cannot be read offline, both
 * of which are read again.
 */
type ImagePhase = "loading" | "drawn" | "missing" | "offline";

/**
 * What a figure is drawn for. `waiting`: nothing yet, before the vault is
 * first listed; `notAskedFor`: a web image, until the person asks for it;
 * `notFound`: no file matches, or a web image's scheme may not
 * load; `image`: the image it shows (or fails to), whose shared URL it holds.
 */
type FigureState =
  | { readonly _tag: "waiting" }
  | { readonly _tag: "notAskedFor"; readonly url: string }
  | { readonly _tag: "notFound" }
  | { readonly _tag: "image"; readonly key: ImageKey; readonly phase: ImagePhase };

/** The file `embed`, in the note at `notePath`, shows an image of. */
const fileOf = (files: LinkedFiles, notePath: NotePath, embed: Embed): NotePath | undefined => {
  if (embed.syntax === "web") return undefined;
  const resolve = embed.syntax === "wiki" ? resolveLink : resolveMarkdownDestination;
  return resolve(files, notePath, embed.target);
};

/** The file of `files` whose image is drawn at `element`, in the note at `notePath`; undefined for one on the web, or none. */
export const imageShownAt = (
  element: Element,
  files: LinkedFiles,
  notePath: NotePath,
): NotePath | undefined => {
  const figure = element.closest(`.${FIGURE_CLASS}`);
  return figure === null ||
    figure.querySelector("img") === null ||
    // Of a note embedded in this one, whose place is another.
    figure.closest(`.${NOTE_EMBED_CONTENT_CLASS}`) !== null
    ? undefined
    : fileOf(files, notePath, embedOfFigure(figure));
};

export type EmbedImages = {
  /** Fills the figures drawn since the last call and lets go of the ones no longer drawn. */
  readonly sync: () => void;
  readonly destroy: () => void;
};

/**
 * Draws the image of each embed into its figure (see `FIGURE_CLASS` in
 * render.ts): finds the file with the link resolver and reads its bytes, or
 * takes a web image's URL as it is once the person asks for it, and puts the `<img>` in only once it is
 * decoded. A figure whose file is not found, or cannot be read or decoded,
 * or whose web image may not or does not load, shows a box saying so.
 *
 * Each file is read once while any figure shows it, and its object URL is
 * revoked when none does. A line redrawn with the same embed takes over the
 * old figure's image, so typing never reloads or flickers it. When the vault
 * is listed again, or its server can be reached again, figures whose file was
 * not found or could not be read offline look again.
 */
export const attachEmbedImages = (root: HTMLElement, source: ImageSource): EmbedImages => {
  const urls = new Map<ImageKey, SharedUrl>();
  const states = new Map<Element, FigureState>();
  /** How many times what could not be read may have come back. */
  let comebacks = 0;

  const acquire = (origin: ImageOrigin): Promise<Loaded> => {
    const shared = urls.get(origin.key);
    if (shared !== undefined) {
      shared.users += 1;
      return shared.loaded;
    }
    const loaded = origin.open();
    urls.set(origin.key, { loaded, users: 1 });
    return loaded;
  };

  const fromVault = (path: NotePath): ImageOrigin => ({
    _tag: "ImageOrigin",
    key: `vault:${path}`,
    open: () =>
      source.read(path).then((read): Loaded =>
        match(read, {
          Ok: ({ value }) => ({
            _tag: "ObjectUrl",
            url: URL.createObjectURL(new Blob([value], { type: imageMimeTypeOf(path) ?? "" })),
          }),
          Err: ({ error }) =>
            match(error, {
              FileNotFound: () => ({ _tag: "Failed", failure: "missing" }),
              ImageOffline: () => ({ _tag: "Failed", failure: "offline" }),
              VaultAccessFailed: () => ({ _tag: "Failed", failure: "unloadable" }),
            }),
        }),
      ),
  });

  const fromWeb = (url: string): ImageOrigin => ({
    _tag: "ImageOrigin",
    key: `web:${url}`,
    open: () => Promise.resolve({ _tag: "WebUrl", url }),
  });

  const revoke = ({ loaded }: SharedUrl) =>
    void loaded.then((url) => {
      if (url._tag === "ObjectUrl") URL.revokeObjectURL(url.url);
    });

  const release = (key: ImageKey) => {
    const shared = urls.get(key);
    if (shared === undefined) return;
    shared.users -= 1;
    if (shared.users > 0) return;
    urls.delete(key);
    revoke(shared);
  };

  const showFailure = (figure: HTMLElement, embed: Embed, failure: Failure) => {
    const box = document.createElement("span");
    box.className = FIGURE_FAILED_CLASS;
    box.append(t(FAILURES[failure], { file: nameShownFor(embed) }));
    figure.removeAttribute("style");
    figure.replaceChildren(box);
  };

  /** Says which site the web image at `url` is on, with a button that loads it. */
  const showNotAskedFor = (figure: HTMLElement, url: URL) => {
    const host = url.hostname;
    const box = document.createElement("span");
    box.className = FIGURE_WAITING_CLASS;
    const says = document.createElement("span");
    says.append(t(editorMessages.webImage, { host }));
    const button = document.createElement("button");
    button.type = "button";
    button.className = FIGURE_LOAD_CLASS;
    button.ariaLabel = t(editorMessages.loadWebImageFrom, { host });
    button.append(t(editorMessages.loadWebImage));
    // Pressing it neither moves the caret nor takes the focus, nor starts a selection.
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", () => askFor(url.href));
    box.append(says, button);
    figure.removeAttribute("style");
    figure.replaceChildren(box);
  };

  /**
   * Reserves the image's place while it loads, as far as its size is known:
   * from its embed's size, or the natural size it was seen at before.
   */
  const reserve = (figure: HTMLElement, embed: Embed, key: ImageKey) => {
    const size = drawnSizeOf(embed.size, naturalSizes.get(key));
    const width = size?.width ?? embed.size?.width;
    if (width === undefined) return;
    figure.style.setProperty("--figure-width", `${width}px`);
    if (size !== undefined) figure.style.aspectRatio = `${size.width} / ${size.height}`;
  };

  const load = (figure: HTMLElement, embed: Embed, origin: ImageOrigin) => {
    const { key } = origin;
    const loading: FigureState = { _tag: "image", key, phase: "loading" };
    const comebacksBefore = comebacks;
    states.set(figure, loading);
    // The box of a web image asked for keeps the place, as it is, until then.
    if (figure.firstChild === null) reserve(figure, embed, key);
    // Whether the figure is still drawn for this load, which then may finish.
    const stillFor = (phase: Exclude<ImagePhase, "loading">) => {
      if (states.get(figure) !== loading) return false;
      states.set(figure, { _tag: "image", key, phase });
      return true;
    };
    void acquire(origin).then(async (loaded) => {
      if (loaded._tag === "Failed") {
        const { failure } = loaded;
        if (stillFor(failure === "unloadable" ? "drawn" : failure)) {
          showFailure(figure, embed, failure);
          // Back while this read was failing: nothing more will tell.
          if (failure === "offline" && comebacks !== comebacksBefore) lookAgain();
        }
        return;
      }
      const image = new Image();
      image.alt = "";
      image.draggable = false;
      image.src = loaded.url;
      const decoded = await fromPromise(
        () => image.decode(),
        (cause) => new ImageDecodeFailed(cause),
      );
      if (!stillFor("drawn")) return;
      match(decoded, {
        Ok: () => {
          naturalSizes.set(key, { width: image.naturalWidth, height: image.naturalHeight });
          sizeImage(image, embed);
          figure.removeAttribute("style");
          figure.replaceChildren(image);
        },
        Err: ({ error }) =>
          match(error, { ImageDecodeFailed: () => showFailure(figure, embed, "unloadable") }),
      });
    });
  };

  const originOf = (embed: Embed): Origin => {
    if (embed.syntax === "web") {
      const url = URL.parse(embed.target);
      if (url === null || !LOADABLE_PROTOCOLS.has(url.protocol)) {
        return { _tag: "Failed", failure: "unloadable" };
      }
      return askedFor.has(url.href) ? fromWeb(url.href) : { _tag: "NotAskedFor", url };
    }
    const files = source.files.current();
    if (files === undefined) return { _tag: "Waiting" };
    const path = fileOf(files, source.notePath, embed);
    return path === undefined ? { _tag: "Failed", failure: "missing" } : fromVault(path);
  };

  /**
   * Draws the image of `origin` into `figure`: takes over a figure no longer
   * drawn that shows the same image, from `freed`, if there is one, so its
   * image stays put.
   */
  const takeOverOrLoad = (
    figure: HTMLElement,
    embed: Embed,
    origin: ImageOrigin,
    freed: Map<ImageKey, HTMLElement[]>,
  ) => {
    const old = freed.get(origin.key)?.shift();
    if (old === undefined) {
      load(figure, embed, origin);
      return;
    }
    const state = states.get(old);
    states.delete(old);
    if (state?._tag !== "image" || state.phase === "loading") {
      // Still loading: load again for the new figure, sharing the same read.
      figure.replaceChildren(...old.childNodes);
      load(figure, embed, origin);
      release(origin.key);
      return;
    }
    states.set(figure, state);
    figure.replaceChildren(...old.childNodes);
    // The embed's size may have changed with its source.
    if (figure.firstChild instanceof HTMLImageElement) sizeImage(figure.firstChild, embed);
  };

  /**
   * Starts drawing `figure`: its image, or what stands in for it.
   */
  const fill = (figure: HTMLElement, freed: Map<ImageKey, HTMLElement[]>) => {
    const embed = embedOfFigure(figure);
    match(originOf(embed), {
      Waiting: () => states.set(figure, { _tag: "waiting" }),
      NotAskedFor: ({ url }) => {
        states.set(figure, { _tag: "notAskedFor", url: url.href });
        showNotAskedFor(figure, url);
      },
      Failed: ({ failure }) => {
        states.set(figure, { _tag: "notFound" });
        showFailure(figure, embed, failure);
      },
      ImageOrigin: (origin) => takeOverOrLoad(figure, embed, origin, freed),
    });
  };

  const sync = () => {
    // Figures no longer drawn, by image, for the new ones to take over.
    const freed = new Map<ImageKey, HTMLElement[]>();
    for (const [figure, state] of states) {
      if (figure.isConnected) continue;
      if (state._tag === "image" && figure instanceof HTMLElement) {
        freed.set(state.key, [...(freed.get(state.key) ?? []), figure]);
      } else {
        states.delete(figure);
      }
    }
    for (const figure of ownElements(root, `.${FIGURE_CLASS}`)) {
      if (!states.has(figure)) fill(figure, freed);
    }
    for (const [key, figures] of freed) {
      for (const figure of figures) {
        states.delete(figure);
        release(key);
      }
    }
  };

  /**
   * The vault was listed again, or its server can be reached again: look
   * again for the files not found, not looked for yet, found but gone when
   * read, or not to be read offline.
   */
  const lookAgain = () => {
    for (const [figure, state] of states) {
      // Its button may be being pressed.
      if (state._tag === "notAskedFor") continue;
      if (state._tag === "image" && (state.phase === "loading" || state.phase === "drawn")) {
        continue;
      }
      states.delete(figure);
      // Every figure gone with this file lets go of it, so it is read afresh.
      if (state._tag === "image") release(state.key);
    }
    sync();
  };

  /** Loads the web image at `url` where it waits; its box stays until it is drawn. */
  const loadAskedFor = (url: string) => {
    for (const [figure, state] of states) {
      if (state._tag !== "notAskedFor" || state.url !== url) continue;
      states.delete(figure);
      const button = figure.querySelector(`.${FIGURE_LOAD_CLASS}`);
      if (button !== null) button.ariaDisabled = "true";
    }
    sync();
  };

  const cameBack = () => {
    comebacks += 1;
    lookAgain();
  };

  /** Has the figures drawn for the image `from` be those of `to`, which is the same one. */
  const renamed = (from: NotePath, to: NotePath) => {
    const [was, now] = [`vault:${from}`, `vault:${to}`] as const;
    const size = naturalSizes.get(was);
    if (size !== undefined) naturalSizes.set(now, size);
    const url = urls.get(was);
    if (url === undefined) return;
    // One still loading is loaded again as its embed is drawn again.
    for (const [figure, state] of states) {
      if (state._tag === "image" && state.key === was) states.set(figure, { ...state, key: now });
    }
    urls.delete(was);
    const shared = urls.get(now);
    if (shared === undefined) {
      urls.set(now, url);
      return;
    }
    shared.users += url.users;
    // `to` was drawn already, from a URL of its own; an image decoded needs its no more.
    revoke(url);
  };

  const stopRenaming = source.onRenamed?.(renamed);
  const unsubscribe = source.files.onChange(cameBack);
  const stopRetrying = source.onRetry?.(cameBack);
  onAskedFor.add(loadAskedFor);
  sync();

  return {
    sync,
    destroy: () => {
      unsubscribe();
      stopRetrying?.();
      stopRenaming?.();
      onAskedFor.delete(loadAskedFor);
      for (const state of states.values()) if (state._tag === "image") release(state.key);
      states.clear();
    },
  };
};
