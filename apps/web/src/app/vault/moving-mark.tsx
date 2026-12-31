import { folderOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { useMovesUnderWay } from "./moves.ts";
import { movingMessages } from "./moving.messages.ts";

/** Says the file or folder at `path` is being renamed or moved: a ring after its name; nothing otherwise. */
export const MovingMark = (props: { readonly path: NotePath }) => {
  const move = useMovesUnderWay().find(({ from }) => from === props.path);
  if (move === undefined) return null;
  const isRename = folderOf(move.from) === folderOf(move.to);
  return (
    <span
      role="img"
      aria-label={t(isRename ? movingMessages.renamingNow : movingMessages.movingNow)}
      className="moving-mark"
    />
  );
};
