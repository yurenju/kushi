import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import type { TaskView } from "./task-view.ts";
import { tasksMessages } from "./tasks.messages.ts";

const VIEWS: readonly { readonly view: TaskView; readonly name: Message }[] = [
  { view: "list", name: tasksMessages.listView },
  { view: "week", name: tasksMessages.weekView },
];

/** 清單｜一週, beside the name of the task page: which of the two it shows. */
export const TaskViewChoice = (props: {
  readonly view: TaskView;
  readonly onChoose: (view: TaskView) => void;
}) => (
  <div className="joined-buttons" role="group" aria-label={t(tasksMessages.views)}>
    {VIEWS.map(({ view, name }) => (
      <button
        key={view}
        type="button"
        aria-pressed={view === props.view}
        onClick={() => props.onChoose(view)}
      >
        {t(name)}
      </button>
    ))}
  </div>
);
