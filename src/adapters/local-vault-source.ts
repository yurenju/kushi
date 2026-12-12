import { type AsyncResult, err, fromPromise, ok } from "../lib/result/index.ts";
import { fileSystemVault } from "./file-system-vault.ts";
import { type OpenOutcome, OpenFailed, type VaultSource } from "./vault-source.ts";

declare global {
  interface Window {
    /** File System Access: Chromium has it, other browsers do not. */
    showDirectoryPicker?: (options: {
      mode: "read" | "readwrite";
    }) => Promise<FileSystemDirectoryHandle>;
  }
}

/** The part of `window` local mode needs, bound to it; undefined where the browser lacks it. */
export type DirectoryPicker = {
  readonly showDirectoryPicker: Window["showDirectoryPicker"] | undefined;
};

/** The picker closed without a folder. */
class PickerCancelled {
  readonly _tag = "PickerCancelled";
}

/**
 * Local mode (本機模式): a folder on this computer, picked through File
 * System Access. Whether it is possible is decided by the feature, never by
 * the browser's name, so a Chromium with it switched off (Brave) is
 * unsupported too.
 */
export const localVaultSource = (picker: DirectoryPicker): VaultSource => ({
  start: async () =>
    picker.showDirectoryPicker === undefined ? { _tag: "Unsupported" } : { _tag: "NoVault" },
  open: async (): AsyncResult<OpenOutcome, OpenFailed> => {
    const show = picker.showDirectoryPicker;
    if (show === undefined) return ok({ _tag: "Cancelled" });
    const picked = await fromPromise(
      () => show({ mode: "readwrite" }),
      (cause) =>
        cause instanceof DOMException && cause.name === "AbortError"
          ? new PickerCancelled()
          : new OpenFailed(cause),
    );
    if (picked._tag === "Ok") return ok({ _tag: "Opened", vault: fileSystemVault(picked.value) });
    const error = picked.error;
    return error._tag === "PickerCancelled" ? ok({ _tag: "Cancelled" }) : err(error);
  },
});
