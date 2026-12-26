import type { MouseEvent } from "react";
import { ABOVE_SEPARATOR, type Task } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * Under the title of a subtask (子任務) that is listed apart from its parent:
 * the tasks above it, the topmost first. Too long, what is in the middle goes
 * first. A click goes to where it belongs.
 */
export const TaskParents = (props: {
  readonly above: readonly Task[];
  readonly onGoTo: (event: MouseEvent) => void;
}) => {
  const names = props.above.map(({ title }) => title);
  const path = names.join(ABOVE_SEPARATOR);
  const parts = [names[0], names.slice(1, -1).join(ABOVE_SEPARATOR), names.slice(1).at(-1)];
  return (
    <div className="task-parents-line">
      <button
        type="button"
        className="task-parents"
        title={path}
        aria-label={t(tasksMessages.belongsTo, { path })}
        onClick={props.onGoTo}
      >
        {parts.map(
          (part, index) =>
            part !== undefined &&
            part !== "" && (
              <span key={index} className={index === 1 ? "task-parents-middle" : undefined}>
                {index > 0 && ABOVE_SEPARATOR}
                {part}
              </span>
            ),
        )}
      </button>
    </div>
  );
};
