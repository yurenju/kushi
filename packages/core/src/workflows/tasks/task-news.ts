import type { Task } from "../../core/tasks/index.ts";
import type { NotePath } from "../../core/vault/index.ts";

/**
 * What came of changing the tasks (任務庫), for the person to be told of. The
 * app says it in words, and has its buttons run what comes with it here.
 */
export type TaskNews =
  /**
   * The changes could not be written; `tryAgain` tries that again now, and
   * `drop` (放棄修改) lets go of them: undefined while trying again may well do.
   */
  | {
      readonly _tag: "SaveFailed";
      readonly tryAgain: () => void;
      readonly drop: (() => void) | undefined;
    }
  /** What `SaveFailed` told is over. */
  | { readonly _tag: "SaveFailureOver" }
  /** The file was changed by something else into one that cannot be merged, and is left as it is: the tasks here are in `copy`. */
  | { readonly _tag: "KeptInCopy"; readonly copy: NotePath }
  /** The deleted task `task` is back, but linked to its folder no more: that was linked to `other` since. */
  | { readonly _tag: "BackWithoutFolder"; readonly task: Task; readonly other: Task };
