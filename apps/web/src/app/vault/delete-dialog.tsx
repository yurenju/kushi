import { useId } from "react";
import { type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import {
  type NotePath,
  splitExtension,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import type { TaskUsing } from "@kushi/core/editor/core/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { DialogWarning, useModalDialog } from "../shell/dialog.tsx";
import type { DeleteQuestion } from "./delete-question.ts";
import { type Found, useLinkCheck } from "./link-check.ts";
import { sentences } from "../joining.ts";
import { commonMessages } from "../common.messages.ts";
import { deletingMessages } from "./deleting.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** How many of each kind, tasks, notes and canvases, are listed; the rest are counted. */
const LISTED = 5;

type DeleteDialogProps = {
  /** What to delete. It is read as the dialog mounts. */
  readonly question: DeleteQuestion;
  /** What becomes of it (`Trash.explanation`). */
  readonly explanation: string;
  /** 刪除 was chosen; the dialog has closed. */
  readonly onDelete: () => void;
  /** Closed without deleting: 取消, Esc or a click outside. */
  readonly onCancel: () => void;
};

/** A list in the warning: what uses what would be deleted, in one way. */
type Uses = {
  readonly key: string;
  /** What is said over the list. */
  readonly says: string;
  /** A line for each listed, by what tells it from the others. */
  readonly listed: readonly (readonly [id: string, line: string])[];
  /** How the rest are counted; undefined when all are listed. */
  readonly more: string | undefined;
};

/** What the last line says of the `count` not listed; undefined for none. */
const moreOf = (message: Message<"count">, count: number): string | undefined =>
  count > 0 ? t(message, { count }) : undefined;

const taskLine = (task: Task): string => {
  const title = taskName(task);
  switch (task.status) {
    case "open":
      return title;
    case "done":
      return t(deletingMessages.doneTask, { title });
    case "cancelled":
      return t(deletingMessages.cancelledTask, { title });
    default:
      return unreachable(task.status);
  }
};

/** The tasks, a list for each thing they lose; `LISTED` in all: one of each list, then those that lose the most. */
const usesByTasks = (question: DeleteQuestion, using: readonly TaskUsing[]): readonly Uses[] => {
  const byLoss = [...Map.groupBy(using, ({ loses }) => loses)];
  const first = byLoss.flatMap(([, tasks]) => tasks.slice(0, 1));
  const listed = new Set([...new Set([...first, ...using])].slice(0, LISTED));
  return byLoss.map(([loses, tasks]) => {
    const here = tasks.filter((each) => listed.has(each));
    return {
      key: loses,
      says: question.usedByTasks(loses, tasks.length),
      listed: here.map(({ task }) => [task.id, taskLine(task)]),
      more: moreOf(deletingMessages.moreUses, tasks.length - here.length),
    };
  });
};

/** The files at `paths`, each said as `line` has it: with its folder, without the ending. */
const usesByFiles = (
  key: string,
  says: string,
  paths: readonly NotePath[],
  line: (path: NotePath) => string,
  more: Message<"count">,
): readonly Uses[] =>
  paths.length === 0
    ? []
    : [
        {
          key,
          says,
          listed: paths.slice(0, LISTED).map((path) => [path, line(path)]),
          more: moreOf(more, paths.length - LISTED),
        },
      ];

const usesIn = (question: DeleteQuestion, found: Found): readonly Uses[] => {
  const notes = found.notes.linking;
  const canvases = found.canvases.using;
  const { notes: published, canTakeDown } = found.published;
  return [
    ...usesByFiles(
      "published",
      sentences(
        question.published(published.length),
        canTakeDown ? t(deletingMessages.unpublishFirst) : undefined,
      ),
      published,
      withoutNoteExtension,
      deletingMessages.moreNotes,
    ).map((said) => (question.folder === undefined ? { ...said, listed: [] } : said)),
    ...usesByTasks(question, found.tasks ?? []),
    ...usesByFiles(
      "notes",
      question.linkedFrom(notes.length),
      notes,
      withoutNoteExtension,
      deletingMessages.moreNotes,
    ),
    ...usesByFiles(
      "canvases",
      question.usedOnCanvases(canvases.length),
      canvases,
      (path) => splitExtension(path)[0],
      deletingMessages.moreUses,
    ),
  ];
};

/** What is said of all that could not be read: whether it uses the files, or is published, is not known. */
const unreadIn = ({ tasks, notes, canvases, published }: Found): readonly string[] =>
  [
    moreOf(deletingMessages.unreadPublished, published.unread),
    tasks === undefined ? t(deletingMessages.unreadTasks) : undefined,
    moreOf(deletingMessages.unread, notes.unread),
    moreOf(deletingMessages.unreadCanvases, canvases.unread),
  ].filter((says) => says !== undefined);

/** What the check found: a warning, of articles that stay on the website first, what it could not read, or, with neither, that nothing uses it. */
export const CheckResult = (props: {
  readonly question: DeleteQuestion;
  readonly found: Found;
  /** Something else is said that it is used by, or may be. */
  readonly isElse?: boolean;
}) => {
  const uses = usesIn(props.question, props.found);
  const unread = unreadIn(props.found);
  return (
    <>
      {uses.length > 0 && (
        <DialogWarning>
          {uses.map(({ key, says, listed, more }) => (
            <div key={key} className="delete-dialog-uses">
              <p>{says}</p>
              {listed.length > 0 && (
                <ul>
                  {listed.map(([id, line]) => (
                    <li key={id}>{line}</li>
                  ))}
                  {more !== undefined && <li>{more}</li>}
                </ul>
              )}
            </div>
          ))}
        </DialogWarning>
      )}
      {unread.map((says) => (
        <p key={says} className="delete-dialog-unread">
          {says}
        </p>
      ))}
      {uses.length === 0 && unread.length === 0 && props.isElse !== true && (
        <span className="visually-hidden">{props.question.notUsed}</span>
      )}
    </>
  );
};

/**
 * 刪除「〈名稱〉」？: the confirmation (Dialog in docs/design-system.md)
 * before anything is deleted. It opens as it mounts, focus on 取消, and
 * checks which tasks, notes and canvases use it, and whether it is published; 刪除 waits for that. Unmount
 * it once it closes, by either way it ends.
 */
export const DeleteDialog = (props: DeleteDialogProps) => {
  const { dialog, end } = useModalDialog();
  const ids = useId();
  const check = useLinkCheck(props.question);
  const checking = check._tag === "Checking";
  return (
    <dialog
      ref={dialog}
      className="dialog delete-dialog"
      aria-labelledby={`${ids}-title`}
      // A live region tells only what changes: the check under way is read with the dialog.
      aria-describedby={checking ? `${ids}-text ${ids}-links` : `${ids}-text`}
      closedby="any"
      onClose={() => end(props.onCancel)}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {props.question.title}
      </h1>
      <p id={`${ids}-text`} className="dialog-text">
        {props.explanation}
      </p>
      <div role="status" id={`${ids}-links`} className="delete-dialog-links">
        {checking ? (
          <p className="delete-dialog-checking">{t(deletingMessages.checking)}</p>
        ) : (
          <CheckResult question={props.question} found={check} />
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => end(props.onCancel)}>
          {t(commonMessages.cancel)}
        </button>
        <button
          type="button"
          className="button button-danger"
          disabled={checking}
          onClick={() => end(props.onDelete)}
        >
          {t(deletingMessages.delete)}
        </button>
      </div>
    </dialog>
  );
};
