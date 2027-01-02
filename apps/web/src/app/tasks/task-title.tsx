import {
  type ChangeEvent,
  type CompositionEvent,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  nameTypedIn,
  type Tag,
  type Task,
  taskName,
  titleNamed,
  wholeTitle,
} from "@kushi/core/core/tasks/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { DescriptionIcon, FolderIcon } from "../icons.tsx";
import { type BoxLeft, useInPlaceBox } from "../shell/in-place-box.ts";
import { useTagSuggestions } from "./tag-suggestions.tsx";
import { type OnTag, WithTags } from "./task-tags.tsx";
import type { TypedText } from "./half-edited.ts";
import type { TaskEditing } from "./use-task-editing.ts";
import { t } from "../../lib/i18n/index.ts";
import { daysMessages } from "../days/days.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** The ID of the title in the row `rowId` (`rowIdOf`) in the document, for who puts the focus on it. */
export const taskTitleId = (rowId: string): string => `${rowId}-title`;

/** After the title of a task that has a description (說明): that it has. */
export const DescriptionMark = (props: { readonly task: Task }) =>
  props.task.description === "" ? null : (
    <span role="img" aria-label={t(tasksMessages.hasDescription)} className="task-description-mark">
      <DescriptionIcon />
    </span>
  );

/** After the title of a task linked to a folder (連結目錄): that it is. */
export const FolderMark = (props: { readonly task: Task }) =>
  props.task.folder === null ? null : (
    <span role="img" aria-label={t(tasksMessages.hasFolder)} className="task-description-mark">
      <FolderIcon />
    </span>
  );

/** The ID of the tags after that title. */
export const taskTagsId = (rowId: string): string => `${rowId}-tags`;

const OPENS = {
  toEdit: tasksMessages.editsTitle,
  toRead: tasksMessages.readsDescription,
  mainNote: tasksMessages.opensMainNote,
} as const;

/**
 * A task's title, over as many lines as it takes, and its tags. A click opens
 * the task, to edit it in its place or over the page, or goes to its main note (主筆記).
 */
export const TaskTitle = (props: {
  readonly task: Task;
  readonly rowId: string;
  /** What a click does: opens the task to be edited in its place, or only read while tasks cannot be changed, over the page, or goes to its main note. */
  readonly opens: "toEdit" | "toRead" | "over" | "mainNote";
  /** Whether it says that the task is overdue: the row may have no room for its day. */
  readonly overdue: boolean;
  readonly onOpen: (event: MouseEvent) => void;
  /** As in `TaskListProps`. */
  readonly tag?: Tag | undefined;
  readonly onTag: OnTag;
}) => {
  const { task, opens } = props;
  // The name is said in place of what is in the button, the mark too.
  const parts = [
    taskName(task),
    ...(task.description === "" ? [] : [t(tasksMessages.hasDescription)]),
    ...(task.folder === null ? [] : [t(tasksMessages.hasFolder)]),
    ...(opens === "over" && props.overdue ? [t(daysMessages.overdueThere)] : []),
    // Over the page, it is a dialog, which the button says it has.
    ...(opens === "over" ? [] : [t(OPENS[opens])]),
  ];
  return (
    <WithTags task={task} tagsId={taskTagsId(props.rowId)} known={props.tag} onTag={props.onTag}>
      <button
        type="button"
        id={taskTitleId(props.rowId)}
        className="task-title"
        data-to-main-note={opens === "mainNote" ? "" : undefined}
        aria-haspopup={opens === "over" ? "dialog" : undefined}
        aria-label={parts.join(t(tasksMessages.separator))}
        onClick={props.onOpen}
      >
        {taskName(task)}
        <DescriptionMark task={task} />
        <FolderMark task={task} />
      </button>
    </WithTags>
  );
};

/** Has a box tell what is typed in it as the title, which `typedAs` makes of its text: spread it on the box. */
const typingProps = (editing: TaskEditing, typedAs: (text: string) => Partial<TypedText>) => ({
  onChange: ({ currentTarget, nativeEvent }: ChangeEvent<HTMLTextAreaElement>) =>
    editing.onType(
      typedAs(currentTarget.value),
      nativeEvent instanceof InputEvent && nativeEvent.isComposing,
    ),
  onCompositionEnd: ({ currentTarget }: CompositionEvent<HTMLTextAreaElement>) =>
    editing.onType(typedAs(currentTarget.value)),
  onFocus: () => editing.onFocus("title"),
});

/** What a title's box begins with, what is typed so far in the other layout's box, it may be, and its caret's place there. */
type Begun = { readonly text: string; readonly caret: number; readonly beside: readonly Tag[] };

const beginWith = (was: string, { typed }: TaskEditing, nameOnly: boolean): Begun => {
  const { title, name } = typed() ?? { title: was, name: undefined };
  if (nameOnly) {
    const { text, tags } = name ?? nameTypedIn(title, was);
    return { text, caret: text.length, beside: tags };
  }
  const whole = name === undefined ? { title, caret: title.length } : wholeTitle(name);
  return { text: whole.title, caret: whole.caret, beside: [] };
};

/** Whether ↓ in `box` has no row to go to. A textarea does not tell its rows: its text is laid out beside it. */
const isOnLastRow = (box: HTMLTextAreaElement): boolean => {
  const mirror = document.createElement("div");
  mirror.className = box.className;
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.inlineSize = `${box.offsetWidth}px`;
  // Something to measure at the very end.
  mirror.textContent = `${box.value}\u200b`;
  box.after(mirror);
  const text = mirror.firstChild;
  const bottomAt = (index: number): number => {
    if (text === null) return 0;
    const range = document.createRange();
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    return range.getBoundingClientRect().bottom;
  };
  const onLast = bottomAt(box.selectionEnd) >= bottomAt(box.value.length);
  mirror.remove();
  return onLast;
};

/** Whether a key pressed in a title's box goes on to the description: Tab, or ↓ on the last row. */
export const goesToDescription = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
  if (isCompositionEvent(event.nativeEvent)) return false;
  return event.key === "Tab" || (event.key === "ArrowDown" && isOnLastRow(event.currentTarget));
};

/** What the row of an open task can ask of its title. */
export type TitleBoxHandle = { readonly focusAtEnd: () => void };

/**
 * The title of an open task, whole, or its name alone (`nameOnly`), where its
 * tags are beside it: one typed in the name goes to them once it is kept.
 * Enter keeps what is typed, Esc leaves it as it was; both close the task.
 */
export const TitleBox = (props: {
  readonly ref: Ref<TitleBoxHandle>;
  readonly task: Task;
  readonly nameOnly?: boolean;
  readonly readOnly: boolean;
  readonly editing: TaskEditing;
  /** It is over: Enter or Esc ended it. */
  readonly onEnd: () => void;
  /** Tab, or ↓ on its last row. */
  readonly onDown: () => void;
}) => {
  const { task, nameOnly, editing } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  const onEnd = (how: BoxLeft): boolean => {
    if (how === "escape") editing.letGo();
    else if (!editing.keepTyped()) return false;
    props.onEnd();
    return true;
  };
  // Not its blur: the focus may go on in the row (`useLeaving`).
  const { onKeyDown } = useInPlaceBox({ onEnd }).boxProps;
  const tags = useTagSuggestions(box);

  // Only as it opens: from then on the box itself has what is typed.
  // Not as the task is by now: a tag half typed may have been saved from it.
  const [was] = useState(() => editing.titleBefore() ?? task.title);
  const [begun] = useState(() => beginWith(was, editing, nameOnly === true));
  const typedAs = (text: string): Partial<TypedText> => {
    if (nameOnly !== true) return { title: text, name: undefined };
    const name = { text, tags: begun.beside };
    return { title: titleNamed(name, was), name };
  };

  const focusAtEnd = () => {
    const element = box.current;
    if (element === null) return;
    element.focus();
    // The end of what was typed: before the tags, when that was the name alone.
    const caret = element.value === begun.text ? begun.caret : element.value.length;
    element.setSelectionRange(caret, caret);
  };
  useImperativeHandle(props.ref, () => ({ focusAtEnd }));

  const goOn = useEffectEvent(() => {
    const typed = editing.typed();
    if (typed === undefined) return;
    box.current?.setSelectionRange(begun.caret, begun.caret);
    // Half typed as a whole: from here on it is as this box has it.
    if (nameOnly === true && typed.name === undefined && typed.title !== was) {
      editing.onType(typedAs(begun.text));
    }
  });
  useLayoutEffect(() => goOn(), []);

  return (
    <>
      <textarea
        ref={box}
        className="task-title-box"
        aria-label={t(tasksMessages.titleBox)}
        rows={1}
        defaultValue={begun.text}
        autoComplete="off"
        data-1p-ignore
        enterKeyHint="done"
        readOnly={props.readOnly}
        {...tags.boxProps}
        {...typingProps(editing, typedAs)}
        onKeyDown={(event) => {
          if (tags.onKey(event)) return;
          if (!goesToDescription(event)) return onKeyDown(event);
          event.preventDefault();
          props.onDown();
        }}
      />
      {tags.list}
    </>
  );
};
