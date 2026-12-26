import type { ReactNode } from "react";
import { tagsBeside, type Task, writtenTag } from "@kushi/core/core/tasks/index.ts";
import "../styles/task-tags.css";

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
  readonly children: ReactNode;
}): ReactNode => {
  const tags = tagsBeside(props.task);
  if (tags.length === 0) return props.children;
  return (
    <span className="task-titled">
      {props.children}
      <span id={props.tagsId} className="task-tags" aria-hidden={props.described}>
        {tags.map((tag) => (
          <span key={tag} className="task-tag">
            {writtenTag(tag)}
          </span>
        ))}
      </span>
    </span>
  );
};
