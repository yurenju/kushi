import { panic } from "@kushi/core/lib/result/index.ts";
import type { Position } from "@kushi/core/editor/core/index.ts";
import { embedAround, LINE_CLASS, positionFromDom } from "./dom-position.ts";
import { isCommandKeyOnly, isCommandShiftOnly } from "./keyboard.ts";
import {
  EXPANDED_ATTRIBUTE,
  LINK_CLASS,
  NOTE_EMBED_ATTRIBUTE,
  SOURCE_ATTRIBUTE,
} from "./render.ts";
import { editorMessages } from "./editor.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * Schemes a link may open. Anything else, such as `javascript:`, opens
 * nothing. `mailto:` is beyond the spec's web links, kept because it only
 * hands an address to the mail app.
 */
const OPENABLE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

const LINKS = `.${LINK_CLASS}, .${LINE_CLASS}[${NOTE_EMBED_ATTRIBUTE}]`;

/** The link of the editor in `root` that `target` is in, if any: the title of a note embedded (嵌入) is one. */
const linkAt = (root: HTMLElement, target: EventTarget | null): HTMLElement | undefined => {
  const link = target instanceof Element ? target.closest(LINKS) : null;
  return link instanceof HTMLElement && root.contains(link) ? link : undefined;
};

/**
 * Opens the file an internal link names: its `target`, as written, without a
 * heading; `beside` what the editor is in (在旁邊打開), or in its place.
 */
export type OpenInternalLink = (target: string, beside: boolean) => void;

/** `OpenInternalLink`, told which link it is: one in a note embedded here starts from that note. */
type OpenLinkAt = (target: string, beside: boolean, link: HTMLElement) => void;

/**
 * Opens a link on Cmd+click (Ctrl+click off Apple platforms): a URL in a new
 * tab, an internal link with `openInternal`. The press is taken over, so the
 * caret does not move and the link stays collapsed. A plain click only places
 * the caret. With Shift held too an internal link opens beside, and a URL
 * is as pressed without. Returns a function that stops listening.
 */
export const attachLinkOpening = (
  root: HTMLElement,
  openInternal: OpenLinkAt | undefined,
): (() => void) => {
  const onMouseDown = (event: MouseEvent) => {
    const beside = isCommandShiftOnly(event);
    if (event.button !== 0 || (!beside && !isCommandKeyOnly(event))) return;
    const link = linkAt(root, event.target);
    const target = link?.dataset["target"];
    if (link === undefined || (beside && target === undefined)) return;
    event.preventDefault();
    if (target !== undefined) {
      openInternal?.(target, beside, link);
      return;
    }
    const url = URL.parse(link.dataset["url"] ?? "");
    if (url !== null && OPENABLE_PROTOCOLS.has(url.protocol)) {
      window.open(url.href, "_blank", "noopener,noreferrer");
    }
  };
  root.addEventListener("mousedown", onMouseDown);
  return () => root.removeEventListener("mousedown", onMouseDown);
};

/**
 * What a finger's tap on `target` does (see `attachTapping`): opens an
 * internal link with `openInternal`. Undefined off a link and on one showing
 * its source, where the browser places the caret.
 */
export const linkTap = (
  root: HTMLElement,
  target: EventTarget | null,
  openInternal: OpenLinkAt,
): (() => void) | undefined => {
  const link = linkAt(root, target);
  if (link === undefined) return undefined;
  if (link.hasAttribute(EXPANDED_ATTRIBUTE) || link.hasAttribute(SOURCE_ATTRIBUTE))
    return undefined;
  const file = link.dataset["target"];
  return file === undefined ? undefined : () => openInternal(file, false, link);
};

/** The floating preview of a hovered link: its URL and 編輯 (see editor.css). */
export const LINK_PREVIEW_CLASS = "kushi-link-preview";

/**
 * How long the pointer may be off both the link and its preview before the
 * preview hides: long enough to cross the gap between them. Not a design
 * token: it is a pointer tolerance, never seen as motion, so design-system.md
 * has nothing to say about it.
 */
const HIDE_DELAY_MS = 150;

/** A CSS time, such as `500ms` or `0.5s`, in milliseconds. */
const milliseconds = (time: string): number | undefined => {
  const match = /^(\d*\.?\d+)(m?s)$/.exec(time.trim());
  if (match === null) return undefined;
  const value = Number(match[1]);
  return match[2] === "s" ? value * 1000 : value;
};

/**
 * Shows the LinkPreview: once the mouse has rested on a link for
 * `--duration-hover-delay`, its URL and 編輯 float below it. 編輯 calls
 * `onEdit` with the position at the end of the URL. The preview lives in
 * `layer`, outside the editable `root`, and is for the mouse only: any key
 * or press in the note, or any scroll (which would leave it floating away
 * from its link), hides it. The spec only says when it shows; hiding on
 * these is a choice, so the preview never covers text being typed.
 * Returns a function that stops listening.
 */
export const attachLinkPreview = (
  root: HTMLElement,
  layer: HTMLElement,
  onEdit: (urlEnd: Position) => void,
): (() => void) => {
  const preview = document.createElement("div");
  preview.className = LINK_PREVIEW_CLASS;
  preview.popover = "manual";
  const url = document.createElement("span");
  url.className = `${LINK_PREVIEW_CLASS}-url`;
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = t(editorMessages.editLink);
  preview.append(url, edit);
  layer.append(preview);

  /** The link the preview is showing, and where its URL ends. */
  let shown: { readonly link: HTMLElement; readonly urlEnd: Position } | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (preview.matches(":popover-open")) preview.hidePopover();
    shown = undefined;
  };

  const scheduleHide = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, HIDE_DELAY_MS);
  };

  const show = (link: HTMLElement, pointer: { readonly x: number; readonly y: number }) => {
    const line = link.isConnected ? positionFromDom(root, link, 0)?.line : undefined;
    // Below the piece of the link the pointer is on, for a link that wraps.
    const pieces = Array.from(link.getClientRects());
    const piece =
      pieces.find(
        (rect) =>
          rect.left <= pointer.x &&
          pointer.x <= rect.right &&
          rect.top <= pointer.y &&
          pointer.y <= rect.bottom,
      ) ?? pieces[0];
    if (line === undefined || piece === undefined) return;
    const href = link.dataset["url"] ?? "";
    url.textContent = href;
    url.title = href;
    shown = { link, urlEnd: { line, column: Number(link.dataset["urlEnd"]) } };
    // One of a note embedded here is not edited here.
    edit.hidden = embedAround(root, link) !== undefined;
    preview.showPopover();
    const room = document.documentElement.clientWidth - preview.offsetWidth;
    preview.style.left = `${Math.max(0, Math.min(piece.left, room))}px`;
    preview.style.top = `${piece.bottom}px`;
  };

  /** The link `target` is in, when it is one in this editor that has a URL. */
  const linkOf = (target: EventTarget | null): HTMLElement | undefined => {
    const link = linkAt(root, target);
    return link?.dataset["url"] === undefined ? undefined : link;
  };

  const onPointerOver = (event: PointerEvent) => {
    const link = linkOf(event.target);
    if (link === undefined || event.pointerType !== "mouse" || event.buttons !== 0) return;
    clearTimeout(hideTimer);
    if (shown?.link === link) return;
    clearTimeout(showTimer);
    const pointer = { x: event.clientX, y: event.clientY };
    const delay =
      milliseconds(getComputedStyle(root).getPropertyValue("--duration-hover-delay")) ??
      panic("the --duration-hover-delay token is missing (see tokens.css)");
    showTimer = setTimeout(() => show(link, pointer), delay);
  };
  const onPointerOut = (event: PointerEvent) => {
    const link = linkOf(event.target);
    if (link === undefined) return;
    if (event.relatedTarget instanceof Node && link.contains(event.relatedTarget)) return;
    clearTimeout(showTimer);
    scheduleHide();
  };
  const keepShowing = () => clearTimeout(hideTimer);
  // Pressing 編輯 keeps the editor focused and its selection where it is.
  const onEditPress = (event: MouseEvent) => event.preventDefault();
  const onEditClick = () => {
    const target = shown?.urlEnd;
    hide();
    if (target !== undefined) onEdit(target);
  };

  root.addEventListener("pointerover", onPointerOver);
  root.addEventListener("pointerout", onPointerOut);
  root.addEventListener("keydown", hide);
  root.addEventListener("pointerdown", hide);
  document.addEventListener("scroll", hide, { capture: true, passive: true });
  // It moves or zooms a canvas (白板) with no scroll.
  document.addEventListener("wheel", hide, { capture: true, passive: true });
  preview.addEventListener("pointerenter", keepShowing);
  preview.addEventListener("pointerleave", scheduleHide);
  edit.addEventListener("mousedown", onEditPress);
  edit.addEventListener("click", onEditClick);
  return () => {
    hide();
    root.removeEventListener("pointerover", onPointerOver);
    root.removeEventListener("pointerout", onPointerOut);
    root.removeEventListener("keydown", hide);
    root.removeEventListener("pointerdown", hide);
    document.removeEventListener("scroll", hide, { capture: true });
    document.removeEventListener("wheel", hide, { capture: true });
    preview.remove();
  };
};
