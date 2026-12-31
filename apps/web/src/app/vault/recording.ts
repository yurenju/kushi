import { useRouteContext } from "@tanstack/react-router";
import type { Recorder } from "@kushi/core/sync/diagnostics/index.ts";

/** The recorder of the app: what is started with it is about the vault open then. */
export const useRecorder = (): Recorder =>
  useRouteContext({ from: "__root__" }).diagnostics.recorder;
