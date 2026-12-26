import { taskName } from "@kushi/core/core/tasks/index.ts";
import { checkboxOf, type NoteText, taskIdOfLine } from "@kushi/core/editor/core/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { taskTagsMessages } from "./task-tags.messages.ts";

/**
 * What the editor draws after a checkbox's text (ListBlock in
 * docs/design-system.md): the day of the task the line is linked to, or, on
 * a line linked to none, 「＋ 變成任務」 while the line is pointed at or has
 * the caret. An empty element: what it says is generated content, so it is
 * never part of the line's text, its selection or a copy.
 */
export const TASK_TAG_CLASS = "kushi-task-tag";

/** What is said after a task line. */
export type TaskTag = {
  /** The task's day in words. */
  readonly text: string;
  /** How it stands out: a task of today, or one whose day has gone by. */
  readonly tone?: "today" | "overdue";
};

/** The tag drawn at the end of `line`, if there is one. */
export const tagOfLine = (line: Element | undefined): HTMLElement | undefined =>
  line?.querySelector<HTMLElement>(`:scope > .${TASK_TAG_CLASS}`) ?? undefined;

const createTag = (): HTMLElement => {
  const tag = document.createElement("span");
  tag.className = TASK_TAG_CLASS;
  tag.contentEditable = "false";
  tag.role = "button";
  tag.ariaHasPopup = "menu";
  return tag;
};

/** Sets the attribute `name` of `element`, or takes it away, touching nothing that stays the same. */
const setAttribute = (element: Element, name: string, value: string | undefined): void => {
  if (value === undefined) element.removeAttribute(name);
  else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
};

/**
 * Draws the tags of `lines`, or of every line, of `note` on their `elements`: `tagOf` says
 * what follows a line linked to the task it is given, or undefined when
 * there is no such task. A checkbox with no title has none. An element that
 * has its tag already keeps it, for the menu open from it.
 */
export const showTaskTags = (
  elements: readonly HTMLElement[],
  note: NoteText,
  tagOf: (id: string) => TaskTag | undefined,
  lines: Iterable<number> = elements.keys(),
): void => {
  for (const line of lines) {
    const element = elements[line];
    if (element === undefined) continue;
    const drawn = tagOfLine(element);
    const checkbox = element.dataset["kind"] === "task" ? checkboxOf(note, line) : undefined;
    if (checkbox === undefined || checkbox.title === "") {
      drawn?.remove();
      continue;
    }
    const id = taskIdOfLine(note, line);
    const said = id === undefined ? undefined : tagOf(id);
    const tag = drawn ?? createTag();
    setAttribute(tag, "data-text", said?.text);
    setAttribute(tag, "data-offer", said === undefined ? t(taskTagsMessages.offer) : undefined);
    setAttribute(tag, "data-tone", said?.tone);
    setAttribute(
      tag,
      "aria-label",
      said === undefined
        ? t(taskTagsMessages.offerLabel, { title: taskName(checkbox) })
        : t(taskTagsMessages.dateLabel, { day: said.text, title: taskName(checkbox) }),
    );
    if (drawn === undefined) element.append(tag);
  }
};
