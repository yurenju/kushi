import type { LinkSuggestion, MatchRange } from "@kushi/core/core/links/index.ts";
import { folderOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { spacedPath } from "../vault/spaced-path.ts";
import { Marked } from "./marked.tsx";

/**
 * Where a file found is, beside its name or under it: its folder, `/` for
 * the root, what was typed bold in it. One shown by a title of its own has
 * its file name after that, all of it while the folder is cut short.
 */
export const FoundPlace = (props: {
  readonly className: string;
  readonly path: NotePath;
  readonly folderMatches?: readonly MatchRange[] | undefined;
  readonly fileName?: LinkSuggestion["fileName"] | undefined;
  /** Whether it has a line of its own, `專案 / 搬家` as the note list has it. */
  readonly spaced?: boolean;
}) => {
  const { path, folderMatches = [], fileName, spaced = false } = props;
  const folder = folderOf(path);
  const write = spaced ? { write: spacedPath } : {};
  const shown =
    folder === undefined ? "/" : <Marked text={folder} ranges={folderMatches} {...write} />;
  if (fileName === undefined) return <span className={props.className}>{shown}</span>;
  return (
    <span className={`${props.className} found-place`}>
      {folder !== undefined && <span className="found-place-folder">{shown}</span>}
      <span className="found-place-file">
        {folder !== undefined && (spaced ? spacedPath("/") : "/")}
        <Marked text={fileName.text} ranges={fileName.matches} />
      </span>
    </span>
  );
};
