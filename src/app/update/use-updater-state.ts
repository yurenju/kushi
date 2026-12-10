import { useSyncExternalStore } from "react";
import type { Updater, UpdaterState } from "./updater.ts";

const noUpdater: UpdaterState = { updateReady: false, latest: { _tag: "NotChecked" } };
const ignore = (): (() => void) => () => {};

/** The updater's state, re-rendering on change; a quiet state without an updater (pnpm dev). */
export const useUpdaterState = (updater: Updater | undefined): UpdaterState =>
  useSyncExternalStore(updater?.subscribe ?? ignore, updater?.getState ?? (() => noUpdater));
