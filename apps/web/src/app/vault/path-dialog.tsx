import type { ReactNode } from "react";
import { type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { choiceDialogMessages } from "../shell/choice-dialog.messages.ts";
import { type Choice, ChoiceDialog, MOST_LISTED } from "../shell/choice-dialog.tsx";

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

/** What a `ChoiceDialog` lists of `choices` for what is typed, each with `icon` before it. */
export const findPaths =
  (choices: readonly PathChoice[], kind: Kind, icon?: ReactNode) =>
  (query: string): { readonly found: readonly Choice<PathChoice>[]; readonly total: number } => {
    const matching = filtered(choices, query, kind);
    return {
      found: matching.slice(0, MOST_LISTED).map((choice) => ({
        id: choice.path ?? "/",
        value: choice,
        shows: (
          <>
            {icon}
            <span className="choice-dialog-path">{shownPath(choice.path, kind)}</span>
          </>
        ),
        note: choice.note,
        problem: choice.problem,
      })),
      total: matching.length,
    };
  };

/** Choosing a folder or a note of the vault (`ChoiceDialog`), by any part of its path, letters in any case. */
export const PathDialog = (props: {
  readonly open: boolean;
  readonly kind: Kind;
  readonly title: string;
  readonly choices: readonly PathChoice[];
  /** The button that chooses: 搬移. */
  readonly action: string;
  /** As `ChoiceDialog` has them. */
  readonly about?: string;
  readonly leave?: string;
  /** Before each of them. */
  readonly icon?: ReactNode;
  /** It closed, with the one chosen, or undefined for none: `open` is to be false. */
  readonly onEnd: (chosen: PathChoice | undefined) => void;
}) => {
  const { kind, choices, icon, onEnd, ...dialog } = props;
  return (
    <ChoiceDialog
      {...dialog}
      kind={kind}
      placeholder={t(
        kind === "folder" ? choiceDialogMessages.typeFolder : choiceDialogMessages.typeNote,
      )}
      find={findPaths(choices, kind, icon)}
      onEnd={(chosen) => onEnd(chosen?.value)}
    />
  );
};
