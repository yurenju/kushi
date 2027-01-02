/** An image of a note being read on a phone, tapped: shown over the whole screen (放大), to look at closely or to delete (刪除圖片). */
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { heldAlong, holdOf, WHOLE, type Zoom } from "@kushi/core/core/phone/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { CloseIcon } from "../icons.tsx";
import { DeleteIcon } from "../menu-icons.tsx";
import { useModalDialog } from "../shell/dialog.tsx";
import { tapsOn } from "../shell/reading.ts";
import { useImageStore } from "./image-store.ts";
import { useImageAt, useImageDeletion } from "./image-deletion.tsx";
import { deletingImageMessages } from "./deleting-image.messages.ts";
import type { ImageInNote } from "./deleting-image.ts";
import { useVaultListing } from "./vault-listing.ts";

type Enlarged = { readonly image: ImageInNote; readonly element: HTMLImageElement };

/** The image of `element`, whole at first; two fingers zoom it, and one drags it when it is larger. */
const Zoomable = ({
  element,
  name,
}: {
  readonly element: HTMLImageElement;
  readonly name: string;
}) => {
  const screen = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLImageElement>(null);
  const zoom = useRef(WHOLE);
  /** Where each finger on it is. */
  const fingers = useRef(new Map<number, { readonly x: number; readonly y: number }>());

  const show = (now: Zoom) => {
    zoom.current = now;
    if (shown.current === null) return;
    shown.current.style.transform = `translate(${now.x}px, ${now.y}px) scale(${now.scale})`;
  };
  const onTurned = useEffectEvent(() => show(WHOLE));
  // Turned, the screen has another middle and it fits otherwise.
  useEffect(() => {
    if (screen.current === null) return undefined;
    const observer = new ResizeObserver(() => onTurned());
    observer.observe(screen.current);
    return () => observer.disconnect();
  }, []);

  const move = (event: PointerEvent, isDown: boolean) => {
    const { current: area } = screen;
    const { current: picture } = shown;
    if (area === null || picture === null) return;
    const { left, top, width, height } = area.getBoundingClientRect();
    const held = () => holdOf([...fingers.current.values()]);
    const from = held();
    const at = { x: event.clientX - left - width / 2, y: event.clientY - top - height / 2 };
    if (isDown) fingers.current.set(event.pointerId, at);
    else fingers.current.delete(event.pointerId);
    const to = held();
    // One more finger, or one less, holds it elsewhere but moves nothing.
    if (from === undefined || to === undefined || event.type !== "pointermove") return;
    const image = {
      // An SVG may have no size of its own.
      width: picture.naturalWidth || width,
      height: picture.naturalHeight || height,
    };
    show(heldAlong(zoom.current, from, to, image, { width, height }));
  };

  return (
    <div
      ref={screen}
      className="enlarged-image-screen"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        move(event, true);
      }}
      onPointerMove={(event) => {
        if (fingers.current.has(event.pointerId)) move(event, true);
      }}
      onPointerUp={(event) => move(event, false)}
      onPointerCancel={(event) => move(event, false)}
    >
      <img ref={shown} src={element.currentSrc || element.src} alt={name} draggable={false} />
    </div>
  );
};

/** Whether the image at `path` is still being stored: it is not once the listing has it. */
const useIsComing = (path: NotePath | undefined): boolean => {
  const images = useImageStore();
  const listing = useVaultListing();
  return useSyncExternalStore(
    listing.subscribeNoteListFiles,
    () =>
      path !== undefined &&
      images.coming().includes(path) &&
      listing.noteListFiles()?.some((each) => each.path === path) !== true,
  );
};

const EnlargedImage = (props: { readonly enlarged: Enlarged; readonly onClose: () => void }) => {
  const { enlarged, onClose } = props;
  const { image, element } = enlarged;
  const { dialog, end } = useModalDialog({ backClosesAlways: true });
  const isComing = useIsComing(image.file);
  const removal = useImageDeletion((isRemoved) => {
    if (isRemoved) end(onClose);
  });
  return (
    <dialog
      ref={dialog}
      className="enlarged-image"
      aria-label={t(deletingImageMessages.enlarged, { name: image.name })}
      onClose={(event) => {
        // Not that of the dialog in it, which React tells of here too.
        if (event.target === event.currentTarget) end(onClose);
      }}
    >
      <header className="enlarged-image-top">
        <button
          type="button"
          className="enlarged-image-close"
          aria-label={t(commonMessages.close)}
          onClick={() => end(onClose)}
        >
          <CloseIcon />
        </button>
        <span className="enlarged-image-name">{image.name}</span>
      </header>
      <Zoomable element={element} name={image.name} />
      <div className="enlarged-image-bottom">
        <button
          type="button"
          className="enlarged-image-delete"
          disabled={isComing}
          onClick={() => removal.ask(image)}
        >
          <DeleteIcon />
          {t(isComing ? deletingImageMessages.stillStoring : deletingImageMessages.button)}
        </button>
      </div>
      {removal.dialog}
    </dialog>
  );
};

/**
 * Has a tap on an image of the note at `path`, drawn in `host`, enlarge it,
 * while the note is being `reading`: what is returned is to be drawn beside
 * it. One not drawn, as a web image no one had loaded, stays as it is.
 */
export const useEnlargedImage = (
  path: NotePath | undefined,
  host: HTMLElement | null,
  reading: boolean,
): ReactNode => {
  const imageAt = useImageAt(path);
  const [enlarged, setEnlarged] = useState<Enlarged | undefined>();
  const onTap = useEffectEvent((event: MouseEvent) => {
    if (host === null || !(event.target instanceof Element)) return;
    const found = imageAt(host, event.target);
    const element = found?.shown.element;
    if (found === undefined) return;
    // The bars stay as they are (`useTaps`).
    event.stopPropagation();
    if (element === undefined) return;
    // Closed, the focus would be back in the text, which scrolls to its caret.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setEnlarged({ image: found.image, element });
  });
  useEffect(() => {
    if (host === null || !reading) return undefined;
    const taps = tapsOn(host);
    const onClick = (event: MouseEvent) => {
      if (event.button === 0 && taps.isTap(event) && !taps.endsSelection()) onTap(event);
    };
    host.addEventListener("click", onClick);
    return () => {
      taps.stop();
      host.removeEventListener("click", onClick);
    };
  }, [host, reading]);
  return (
    enlarged !== undefined && (
      <EnlargedImage enlarged={enlarged} onClose={() => setEnlarged(undefined)} />
    )
  );
};
