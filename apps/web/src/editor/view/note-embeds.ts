/**
 * Other notes shown where they are embedded (嵌入): `![[note]]` alone on its
 * line, or a part of one. render.ts puts the line in an element of its own;
 * here goes what is drawn around it: the note's title, over the line, and
 * its lines under it, only to be read. None of that is text of this note.
 */
import { resolveLink } from "@kushi/core/core/links/index.ts";
import {
  isNote,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import {
  embeddedPart,
  type NoteEmbed,
  type NoteFolds,
  noteEmbedAt,
  parseNote,
  sectionNames,
} from "@kushi/core/editor/core/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import {
  embedAround,
  LINE_CLASS,
  lineElementsOf,
  NOTE_EMBED_CLASS,
  NOTE_EMBED_CONTENT_CLASS,
} from "./dom-position.ts";
import { editorMessages } from "./editor.messages.ts";
import type { ImageSource } from "./embed-images.ts";
import { type ReadOnlyNote, readOnlyNote } from "./read-only.ts";
import { NOTE_EMBED_ATTRIBUTE, type NoteEmbedAt, noteEmbedOfLine } from "./render.ts";

/** What came of reading a note embedded. */
export type EmbeddedText =
  | { readonly _tag: "Read"; readonly text: string }
  /** It is on a server that cannot be reached now, and this device has not kept it. */
  | { readonly _tag: "NotDownloaded" }
  | { readonly _tag: "NotText" }
  | { readonly _tag: "Failed" };

/** The notes a note may embed. */
export type NoteSource = {
  /** The note being edited, which the embeds are resolved from, and which it never shows in itself. */
  readonly notePath: NotePath;
  readonly files: ImageSource["files"];
  /** Whether a file missing from `files` may be there all the same: they are as last known, not listed yet. */
  readonly provisional: () => boolean;
  /** The text of the note at `path` as last read, or as typed and not written yet; undefined before any was read. */
  readonly of: (path: NotePath) => EmbeddedText | undefined;
  /** Calls `listener` when that changes. Returns a function that unsubscribes. */
  readonly subscribe: (path: NotePath, listener: () => void) => () => void;
  /** What the note at `path` is called (筆記標題); undefined when that is its file name. */
  readonly titleOf: (path: NotePath) => string | undefined;
  /** Calls `listener` when that changes, for any note. Returns a function that unsubscribes. */
  readonly onTitles: (listener: () => void) => () => void;
  /** Has the note at `path` read, and again as it changes, until the function returned is called: it is near what is seen. */
  readonly want: (path: NotePath) => () => void;
  /** Where the images come from that the note at `path` embeds. */
  readonly imagesOf: (path: NotePath) => ImageSource;
  readonly open: (path: NotePath, beside: boolean) => void;
  /** Opens a link the note at `from` writes. */
  readonly openLink: (from: NotePath, target: string, beside: boolean) => void;
};

/** Around the note's name and the buttons beside it. */
export const NOTE_EMBED_TITLE_CLASS = "kushi-note-embed-title";
export const NOTE_EMBED_NAME_CLASS = "kushi-note-embed-name";
const NOTE_EMBED_PART_CLASS = "kushi-note-embed-part";
export const NOTE_EMBED_OPEN_CLASS = "kushi-note-embed-open";
/** Folds and unfolds (收合) what is under the title. */
export const NOTE_EMBED_FOLD_CLASS = "kushi-note-embed-fold";

/** Set on the element around a folded one. */
export const NOTE_EMBED_FOLDED_ATTRIBUTE = "data-note-folded";

/** Says why there is nothing to show of the note. */
export const NOTE_EMBED_WHY_CLASS = "kushi-note-embed-why";

/** How far from what is seen a note is read already, so that it is there once it is scrolled to: about a screen. */
const NEAR = "100% 0px";

/** What is drawn under a title. */
type Content =
  /** Nothing yet: it is being read. */
  | { readonly _tag: "Waiting" }
  | { readonly _tag: "Why"; readonly says: string }
  | { readonly _tag: "Text"; readonly text: string; readonly subpath: string };

const sameContent = (one: Content, other: Content): boolean =>
  one._tag === other._tag &&
  (one._tag !== "Why" || other._tag !== "Why" || one.says === other.says) &&
  (one._tag !== "Text" ||
    other._tag !== "Text" ||
    (one.text === other.text && one.subpath === other.subpath));

const why = (says: string): Content => ({ _tag: "Why", says });

/** The name of the file an embed names, for a note that is called nothing else, or is not there. */
const embedName = ({ target }: NoteEmbed): string => withoutNoteExtension(nameOf(target));

const titleButton = (className: string): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  // Pressing it neither moves the caret nor takes the focus, nor starts a selection.
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  return button;
};

/** One embed as drawn. */
type Drawn = {
  readonly element: HTMLElement;
  readonly name: HTMLElement;
  readonly part: HTMLElement;
  readonly fold: HTMLButtonElement;
  readonly open: HTMLButtonElement;
  readonly body: HTMLElement;
  /** The line element it was last drawn for. */
  line: Element | undefined;
  /** The note it is of; undefined for one not found, or not looked for yet. */
  path: NotePath | undefined;
  near: boolean;
  /** Its text changed while it was not near: it is drawn once it is. */
  stale: boolean;
  /** What is drawn under the title; undefined when that is to be drawn anew. */
  content: Content | undefined;
  note: ReadOnlyNote | undefined;
  unsubscribe: () => void;
  letGo: () => void;
};

export type NoteEmbeds = {
  readonly at: NoteEmbedAt;
  /** Draws the embeds of the lines as they are drawn now; also what had to wait while something was composed. */
  readonly sync: () => void;
  /** Draws those that are folded as folded, and the others not. */
  readonly showFolds: () => void;
  /** The line of the embed `target` folds and unfolds, when that is what it is for. */
  readonly foldedAt: (target: EventTarget | null) => number | undefined;
  /** The line of the folded embed the browser is about to show, for what it found in it. */
  readonly foundIn: (target: EventTarget | null) => number | undefined;
  /** Where the note starts from that the link `link` is in, for one of a note embedded here. */
  readonly pathAround: (link: Element) => NotePath | undefined;
  /** What a press on `target` does, when that is a button of an embed's title. */
  readonly pressedAt: (target: EventTarget | null) => ((beside: boolean) => void) | undefined;
  readonly destroy: () => void;
};

/**
 * Draws the notes embedded in the note `root` draws. A note is read once its
 * embed is near what is seen of the page, and followed for as long as it is.
 * Nothing changes while `composing`; `redraw` is asked for when lines may
 * have become embeds, or none, as files came and went; `holding` makes each
 * change of what is drawn.
 */
export const attachNoteEmbeds = (
  root: HTMLElement,
  source: NoteSource,
  editor: {
    readonly composing: () => boolean;
    readonly redraw: () => void;
    readonly folds: () => NoteFolds;
    readonly holding: (change: () => void) => void;
  },
): NoteEmbeds => {
  const drawn = new Map<Element, Drawn>();
  /** Whether something changed that was not drawn, as an input method was composing. */
  let waiting = false;

  const pathOf = ({ target }: NoteEmbed): NotePath | undefined => {
    const files = source.files.current();
    return files === undefined ? undefined : resolveLink(files, source.notePath, target);
  };

  const at: NoteEmbedAt = (note, index) => {
    const embed = noteEmbedAt(note, index);
    if (embed === undefined || embed.target === "") return undefined;
    const path = pathOf(embed);
    return path === undefined || (isNote(path) && path !== source.notePath) ? embed : undefined;
  };

  /** What the note of an embed is called, `path` being where it is. */
  const nameOfNote = (embed: NoteEmbed, path: NotePath | undefined): string =>
    (path === undefined ? undefined : source.titleOf(path)) ?? embedName(embed);

  const contentOf = (embed: NoteEmbed, { path }: Drawn): Content => {
    const { subpath } = embed;
    if (path === undefined) {
      // As last known only, the vault may have it by now.
      return source.files.current() === undefined || source.provisional()
        ? { _tag: "Waiting" }
        : why(t(editorMessages.embedMissing, { note: embedName(embed) }));
    }
    const read = source.of(path);
    if (read === undefined) return { _tag: "Waiting" };
    return match(read, {
      Read: ({ text }): Content => ({ _tag: "Text", text, subpath }),
      NotDownloaded: () => why(t(editorMessages.embedOffline)),
      NotText: () => why(t(editorMessages.embedUnloadable)),
      Failed: () => why(t(editorMessages.embedUnloadable)),
    });
  };

  const showWhy = (one: Drawn, says: string) => {
    one.note?.destroy();
    one.note = undefined;
    const line = document.createElement("p");
    line.className = NOTE_EMBED_WHY_CLASS;
    line.append(says);
    one.body.replaceChildren(line);
  };

  const showText = (one: Drawn, embed: NoteEmbed, path: NotePath, text: string) => {
    const note = parseNote(text.replace(/^\uFEFF/, ""));
    const part = embeddedPart(note, embed.subpath);
    switch (part._tag) {
      case "Empty":
        showWhy(one, t(editorMessages.embedEmpty));
        return;
      case "NoSection": {
        const names = {
          note: nameOfNote(embed, path),
          section: sectionNames(embed.subpath).join(" › "),
        };
        showWhy(one, t(editorMessages.embedNoSection, names));
        return;
      }
      case "Lines": {
        if (one.note === undefined) {
          const lines = document.createElement("div");
          one.body.replaceChildren(lines);
          one.note = readOnlyNote(lines);
          one.note.showImages(source.imagesOf(path));
        }
        // Its callouts are open, those it folds too: none can be opened here.
        one.note.draw({ note, folded: new Set(), sections: false }, part.range);
      }
    }
  };

  /** Draws what is to be under the title of `one` now. */
  const show = (one: Drawn, embed: NoteEmbed) => {
    const content = contentOf(embed, one);
    one.stale = false;
    if (one.content !== undefined && sameContent(one.content, content)) return;
    editor.holding(() => {
      one.content = content;
      if (content._tag === "Text" && one.path !== undefined) {
        showText(one, embed, one.path, content.text);
      } else if (content._tag === "Why") {
        showWhy(one, content.says);
      } else {
        one.note?.destroy();
        one.note = undefined;
        one.body.replaceChildren();
      }
    });
  };

  /** Has `one` draw its line's embed as it is now. */
  const update = (one: Drawn) => {
    const line = one.element.firstElementChild;
    const embed = line === null ? undefined : noteEmbedOfLine(line);
    if (line === null || embed === undefined) return;
    one.line = line;
    const path = pathOf(embed);
    const name = nameOfNote(embed, path);
    if (one.name.textContent !== name) {
      one.name.textContent = name;
      one.fold.ariaLabel = name;
      one.open.ariaLabel = t(editorMessages.openEmbedded, { note: name });
      one.body.ariaLabel = name;
    }
    const part = sectionNames(embed.subpath)
      .map((section) => ` › ${section}`)
      .join("");
    if (one.part.textContent !== part) one.part.textContent = part;
    if (one.open.hidden !== (path === undefined)) one.open.hidden = path === undefined;
    if (one.path !== path) {
      one.unsubscribe();
      one.letGo();
      one.letGo = () => {};
      one.path = path;
      // What is drawn is another note's, whose images are found from elsewhere.
      one.note?.destroy();
      one.note = undefined;
      one.content = undefined;
      if (path !== undefined) {
        one.unsubscribe = source.subscribe(path, () => {
          if (one.near) later(one);
          else one.stale = true;
        });
        if (one.near) one.letGo = source.want(path);
      }
    }
    show(one, embed);
  };

  /** Draws `one` anew, once nothing is composed. */
  const later = (one: Drawn) => {
    if (editor.composing()) waiting = true;
    else update(one);
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const one = drawn.get(target);
        if (one === undefined || one.near === isIntersecting) continue;
        one.near = isIntersecting;
        one.letGo();
        one.letGo = () => {};
        if (!isIntersecting || one.path === undefined) continue;
        one.letGo = source.want(one.path);
        if (one.stale) later(one);
      }
    },
    // Of the page, or of what in it scrolls: a pane.
    { root: document, rootMargin: NEAR, scrollMargin: NEAR },
  );

  const create = (element: HTMLElement): Drawn => {
    const title = document.createElement("div");
    title.className = NOTE_EMBED_TITLE_CLASS;
    title.contentEditable = "false";
    const label = document.createElement("span");
    label.className = NOTE_EMBED_NAME_CLASS;
    const [name, part] = [document.createElement("span"), document.createElement("span")];
    part.className = NOTE_EMBED_PART_CLASS;
    label.append(name, part);
    const [fold, open] = [titleButton(NOTE_EMBED_FOLD_CLASS), titleButton(NOTE_EMBED_OPEN_CLASS)];
    fold.ariaExpanded = "true";
    title.append(...(editor.folds().sections ? [fold] : []), label, open);
    const body = document.createElement("div");
    body.className = NOTE_EMBED_CONTENT_CLASS;
    body.contentEditable = "false";
    body.role = "group";
    element.append(title, body);
    observer.observe(element);
    return {
      element,
      name,
      part,
      fold,
      open,
      body,
      line: undefined,
      path: undefined,
      near: false,
      stale: false,
      content: undefined,
      note: undefined,
      unsubscribe: () => {},
      letGo: () => {},
    };
  };

  const drop = (one: Drawn) => {
    observer.unobserve(one.element);
    one.unsubscribe();
    one.letGo();
    one.note?.destroy();
    drawn.delete(one.element);
  };

  const showFolds = () => {
    if (drawn.size === 0) return;
    const { folded } = editor.folds();
    lineElementsOf(root).forEach((line, index) => {
      if (!line.hasAttribute(NOTE_EMBED_ATTRIBUTE)) return;
      const one = oneAround(line);
      const isFolded = folded.has(index);
      if (one === undefined || one.element.hasAttribute(NOTE_EMBED_FOLDED_ATTRIBUTE) === isFolded) {
        return;
      }
      one.element.toggleAttribute(NOTE_EMBED_FOLDED_ATTRIBUTE, isFolded);
      one.fold.ariaExpanded = String(!isFolded);
      // The browser's find in page still finds what is in it.
      if (isFolded) one.body.setAttribute("hidden", "until-found");
      else one.body.removeAttribute("hidden");
    });
  };

  const sync = () => {
    const all = waiting;
    waiting = false;
    for (const one of drawn.values()) if (!root.contains(one.element)) drop(one);
    for (const element of root.querySelectorAll<HTMLElement>(`:scope > .${NOTE_EMBED_CLASS}`)) {
      const known = drawn.get(element);
      const one = known ?? create(element);
      if (known === undefined) drawn.set(element, one);
      if (all || one.line !== element.firstElementChild) update(one);
    }
    showFolds();
  };

  const unsubscribe = source.files.onChange(() => {
    waiting = true;
    // It syncs once it has drawn the lines.
    if (!editor.composing()) editor.redraw();
  });

  const stopTitles = source.onTitles(() => {
    for (const one of drawn.values()) {
      const embed = one.line === undefined ? undefined : noteEmbedOfLine(one.line);
      if (embed !== undefined && one.name.textContent !== nameOfNote(embed, one.path)) later(one);
    }
  });

  /** The embed the title of which `target` is in, or the lines of which are around it. */
  const oneAround = (target: Element): Drawn | undefined => {
    const element = target.closest(`.${NOTE_EMBED_CLASS}`);
    return element === null ? undefined : drawn.get(element);
  };

  const lineOf = (one: Drawn | undefined): number | undefined => {
    const line = one?.element.querySelector<HTMLElement>(`:scope > .${LINE_CLASS}`);
    const index = line == null ? -1 : lineElementsOf(root).indexOf(line);
    return index === -1 ? undefined : index;
  };

  return {
    at,
    sync,
    showFolds,
    foldedAt: (target) => {
      const button = target instanceof Element ? target.closest(`.${NOTE_EMBED_FOLD_CLASS}`) : null;
      return button === null ? undefined : lineOf(oneAround(button));
    },
    foundIn: (target) => {
      const embed = target instanceof Element ? embedAround(root, target) : undefined;
      return embed === undefined ? undefined : lineOf(drawn.get(embed));
    },
    pathAround: (link) => {
      const embed = embedAround(root, link);
      return embed === undefined ? undefined : drawn.get(embed)?.path;
    },
    pressedAt: (target) => {
      const button = target instanceof Element ? target.closest(`.${NOTE_EMBED_OPEN_CLASS}`) : null;
      const path = button === null ? undefined : oneAround(button)?.path;
      return path === undefined ? undefined : (beside) => source.open(path, beside);
    },
    destroy: () => {
      unsubscribe();
      stopTitles();
      observer.disconnect();
      for (const one of drawn.values()) drop(one);
    },
  };
};
