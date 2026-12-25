import { useSyncExternalStore } from "react";
import { usePhoneLayout } from "./phone-layout.ts";

const query = matchMedia("(pointer: coarse)");

/** Whether what points is a finger, at this moment, however wide the window: a phone or a tablet. */
export const onTouchScreen = (): boolean => query.matches;

const subscribe = (listener: () => void): (() => void) => {
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

/** `onTouchScreen`, followed as it changes: a mouse connected to a tablet. */
export const useTouchScreen = (): boolean => useSyncExternalStore(subscribe, onTouchScreen);

/** Whether canvases (白板) are only looked at here, and none is made: on a phone, and wherever what points is a finger. */
export const useCanvasesOnlyShown = (): boolean =>
  [usePhoneLayout(), useTouchScreen()].includes(true);
