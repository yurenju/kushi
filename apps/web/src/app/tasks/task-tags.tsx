import type { ReactNode } from "react";
import { type Tag, tagsBeside, type Task, writtenTag } from "@kushi/core/core/tasks/index.ts";
import { isCommandShiftOnly } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { tagsMessages } from "./tags.messages.ts";
import "../styles/task-tags.css";

/** Shows the tasks with `tag`; in a pane of its own when `beside`. */
export type OnTag = (tag: Tag, beside: boolean) => void;

/**
 * What a task is called and, after it, its tags (標籤): `children` is its
 * name alone, which is all there is to show when it has none.
 */
export const WithTags = (props: {
  readonly task: Task;
  /** Their ID, for what they describe. */
  readonly tagsId: string;
  /** Whether they are within something with a name, which they are no part of. */
  readonly described?: boolean;
  /** The one the list is of, which is not said again. */
  readonly known?: Tag | undefined;
  /** Shows the tasks with one, or does `beside`; absent, they are only shown. */
  readonly onTag?: OnTag;
  readonly children: ReactNode;
}): ReactNode => {
  const { known, onTag } = props;
  const tags = tagsBeside(props.task, known);
  if (tags.length === 0) return props.children;
  return (
    <span className="task-titled">
      {props.children}
      <span id={props.tagsId} className="task-tags" aria-hidden={props.described}>
        {tags.map((tag) =>
          onTag === undefined ? (
            <span key={tag} className="task-tag">
              {writtenTag(tag)}
            </span>
          ) : (
            <button
              key={tag}
              type="button"
              className="task-tag"
              aria-label={t(tagsMessages.showTagged, { tag: writtenTag(tag) })}
              onClick={(event) => onTag(tag, isCommandShiftOnly(event))}
            >
              <span className="task-tag-name">{writtenTag(tag)}</span>
            </button>
          ),
        )}
      </span>
    </span>
  );
};
