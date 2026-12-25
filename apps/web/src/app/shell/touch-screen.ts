import { useSyncExternalStore } from "react";

const query = matchMedia("(pointer: coarse)");

/** Whether what points is a finger, at this moment, however wide the window: a phone or a tablet. */
export const onTouchScreen = (): boolean => query.matches;

const subscribe = (listener: () => void): (() => void) => {
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

/** `onTouchScreen`, followed as it changes: a mouse connected to a tablet. */
export const useTouchScreen = (): boolean => useSyncExternalStore(subscribe, onTouchScreen);
