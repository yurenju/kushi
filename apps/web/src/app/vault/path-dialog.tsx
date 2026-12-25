import { type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { choiceDialogMessages } from "../shell/choice-dialog.messages.ts";
import { ChoiceDialog, MOST_LISTED } from "../shell/choice-dialog.tsx";

/** A folder or a note the dialog lists. */
export type PathChoice = {
  /** Its path; undefined for the vault's root. */
  readonly path: NotePath | undefined;
  /** Said beside it: 目前所在, say. */
  readonly note?: string;
  /** Why it cannot be chosen; absent when it can. */
  readonly problem?: string;
};

/** What there is to choose from. */
type Kind = "folder" | "note";

/** How the dialog shows a folder or a note: its path from the root, a note's without `.md`, the root itself as `/`. */
const shownPath = (path: NotePath | undefined, kind: Kind): string =>
  path === undefined ? "/" : kind === "note" ? withoutNoteExtension(path) : path;

/** The choices whose shown path has `query` in it, letters in any case. */
const filtered = (choices: readonly PathChoice[], query: string, kind: Kind): PathChoice[] => {
  const lower = query.trim().toLowerCase();
  return choices.filter(({ path }) => shownPath(path, kind).toLowerCase().includes(lower));
};

/** Choosing a folder or a note of the vault (`ChoiceDialog`), by any part of its path, letters in any case. */
export const PathDialog = (props: {
  readonly open: boolean;
  readonly kind: Kind;
  readonly title: string;
  readonly choices: readonly PathChoice[];
  /** The button that chooses: 搬移. */
  readonly action: string;
  /** It closed, with the one chosen, or undefined for none: `open` is to be false. */
  readonly onEnd: (chosen: PathChoice | undefined) => void;
}) => {
  const { open, kind, title, choices, action, onEnd } = props;
  return (
    <ChoiceDialog
      open={open}
      kind={kind}
      title={title}
      placeholder={t(
        kind === "folder" ? choiceDialogMessages.typeFolder : choiceDialogMessages.typeNote,
      )}
      find={(query) => {
        const matching = filtered(choices, query, kind);
        return {
          found: matching.slice(0, MOST_LISTED).map((choice) => ({
            id: choice.path ?? "/",
            value: choice,
            shows: <span className="choice-dialog-path">{shownPath(choice.path, kind)}</span>,
            note: choice.note,
            problem: choice.problem,
          })),
          total: matching.length,
        };
      }}
      action={action}
      onEnd={(chosen) => onEnd(chosen?.value)}
    />
  );
};
