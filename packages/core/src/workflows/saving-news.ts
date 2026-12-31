import type { NotePath } from "../core/vault/index.ts";

/**
 * What came of saving the file at `path`, for the person to be told of. The
 * app says it in words, and has its buttons run what comes with it here.
 */
export type SavingNews =
  /** It was not written; `tryAgain` writes it now. */
  | { readonly _tag: "SaveFailed"; readonly path: NotePath; readonly tryAgain: () => void }
  /**
   * It is over `limit`, in bytes, and was not written; the next change that
   * takes it under that writes it. `open` opens it, closed too, to be cut down.
   */
  | {
      readonly _tag: "TooLarge";
      readonly path: NotePath;
      readonly limit: number;
      readonly open: () => void;
    }
  /** What `SaveFailed` or `TooLarge` told is over. */
  | { readonly _tag: "SaveFailureOver"; readonly path: NotePath }
  /** It is not there any more, with changes not written: they are put back there, or let go. */
  | {
      readonly _tag: "Gone";
      readonly path: NotePath;
      readonly putBack: () => void;
      readonly drop: () => void;
    }
  /** What `Gone` told is decided. */
  | { readonly _tag: "GoneOver"; readonly path: NotePath }
  /** It was changed elsewhere too: it is that now, and what was changed here is in `copy`. */
  | { readonly _tag: "KeptBoth"; readonly path: NotePath; readonly copy: NotePath };
