// Images put in notes, as the browser tells of them, and what is seen of
// them, for the tests of placing images (note-images*.test.tsx).
import { panic } from "@kushi/core/lib/result/index.ts";
import { solidPng } from "../editor/view/solid-png.ts";

export const RED = solidPng(200, 100, [200, 60, 60]);
export const GREEN = solidPng(200, 100, [60, 160, 80]);
export const BLUE = solidPng(200, 100, [60, 90, 200]);

export const imageFile = (name: string, bytes: Uint8Array<ArrayBuffer> = RED): File =>
  new File([bytes], name, { type: "image/png" });

/** What is dragged or on the clipboard: files, and the text of each type. */
const transferOf = (files: readonly File[], texts: Readonly<Record<string, string>>) => {
  const transfer = new DataTransfer();
  for (const [type, text] of Object.entries(texts)) transfer.setData(type, text);
  for (const file of files) transfer.items.add(file);
  return transfer;
};

/** Pastes `files`, and `texts` by type, where the focus is. */
export const pasteFiles = (
  files: readonly File[],
  texts: Readonly<Record<string, string>> = {},
): ClipboardEvent => {
  const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
  // Firefox takes no files from the constructor's.
  Object.defineProperty(event, "clipboardData", { value: transferOf(files, texts) });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
};

/** Tells what is at a point of the window that `files` from the computer are dragged there. */
export const dragFiles = (
  type: "dragenter" | "dragover" | "dragleave" | "drop",
  { x, y }: { readonly x: number; readonly y: number },
  files: readonly File[],
  shiftKey = false,
): DragEvent => {
  const event = new DragEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    shiftKey,
  });
  Object.defineProperty(event, "dataTransfer", { value: transferOf(files, {}) });
  (document.elementFromPoint(x, y) ?? panic("no element there")).dispatchEvent(event);
  return event;
};

/** Drags `files` from the computer to a point of the window and lets go of them there. */
export const dropFiles = (
  at: { readonly x: number; readonly y: number },
  ...files: readonly File[]
): DragEvent => {
  dragFiles("dragenter", at, files);
  dragFiles("dragover", at, files);
  return dragFiles("drop", at, files);
};

/** The same with Shift held: they are to be converted to WebP (轉成 WebP). */
export const dropWithShift = (
  at: { readonly x: number; readonly y: number },
  ...files: readonly File[]
): DragEvent => {
  dragFiles("dragenter", at, files, true);
  dragFiles("dragover", at, files, true);
  return dragFiles("drop", at, files, true);
};

/** The images drawn in `root`, those that came to be seen. */
export const drawnIn = (root: ParentNode = document): HTMLImageElement[] =>
  Array.from(root.querySelectorAll<HTMLImageElement>(".kushi-figure img")).filter(
    ({ complete, naturalWidth }) => complete && naturalWidth > 0,
  );

export const dropLine = (): Element | null => document.querySelector(".kushi-drop-line");

export const noticesShown = (): string[] =>
  Array.from(document.querySelectorAll(".notice"), ({ textContent }) => textContent);
