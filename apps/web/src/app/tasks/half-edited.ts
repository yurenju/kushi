/** What is typed in tasks and not in them yet, once the page it was typed on has it no more. */
import type { NameTyped, Task } from "@kushi/core/core/tasks/index.ts";
import { descriptionAfterMove, type MovePlan } from "@kushi/core/editor/core/index.ts";

/** What of a task is typed. */
export type TaskText = Pick<Task, "title" | "description">;

/**
 * What is typed of a task. Its title is whole, and settled, whichever box it
 * is typed in: where that has only the name (`TitleBox`), `name` is what is
 * in it, for the box it goes on in.
 */
export type TypedText = TaskText & { readonly name?: NameTyped | undefined };

/** What of an open task is typed in: its title, its description, or a new subtask of it. */
export type TaskField = keyof TaskText | "newSubtask";

/** A task half edited. */
export type HalfEditedTask = {
  /** The task, as it was when that began. */
  readonly task: Task;
  readonly typed: TypedText;
  /** What is typed but what an input method is still composing. */
  readonly composed: TypedText;
  /** What the task had when that began, or what has been saved from it since, as the app went to the background. */
  readonly saved: TaskText;
  readonly focused?: TaskField;
};

/** `text` with its links to where `plan` moved the files. */
const relinked = <T extends Partial<TaskText>>(plan: MovePlan, text: T): T =>
  text.description === undefined
    ? text
    : { ...text, description: descriptionAfterMove(plan, text.description) };

/** `draft` after the move `plan`: what is typed links to where the files are now, and is no change for that alone. */
export const draftAfterMove = (
  plan: MovePlan,
  { task, typed, composed, saved, ...rest }: HalfEditedTask,
): HalfEditedTask => ({
  ...rest,
  task: relinked(plan, task),
  typed: relinked(plan, typed),
  composed: relinked(plan, composed),
  saved: relinked(plan, saved),
});

/** Where a page leaves what is typed in a task for the next that edits the task. */
export type HalfEdited = {
  /** What could not be kept of the task `id`, the tasks being off, is typed again when it is next edited. */
  readonly leave: (id: string, unsaved: Partial<TaskText>) => void;
  /**
   * The window crosses 720px, and another page goes on with the draft. It is
   * asked for only then: an input method's word ends as this page goes.
   */
  readonly handOver: (draft: { readonly current: HalfEditedTask | undefined }) => void;
  /** Whether something of the task `id` was left or handed over. */
  readonly has: (id: string) => boolean;
  /** What is typed of the task `id`, for the boxes that show it before `take`. */
  readonly textOf: (id: string) => Partial<TaskText> | undefined;
  /** Goes on with the task `id`: what was left of it, or its draft, which are here no more. */
  readonly take: (id: string) => {
    readonly unsaved: Partial<TaskText> | undefined;
    readonly draft: HalfEditedTask | undefined;
  };
  readonly moved: (plan: MovePlan) => void;
};

export const createHalfEdited = (): HalfEdited => {
  const unsaved = new Map<string, Partial<TaskText>>();
  let handed: { readonly current: HalfEditedTask | undefined } | undefined;
  const draftOf = (id: string) => (handed?.current?.task.id === id ? handed.current : undefined);
  return {
    leave: (id, text) => void unsaved.set(id, text),
    handOver: (draft) => {
      handed = draft;
    },
    has: (id) => unsaved.has(id) || draftOf(id) !== undefined,
    textOf: (id) => draftOf(id)?.typed ?? unsaved.get(id),
    take: (id) => {
      const taken = { unsaved: unsaved.get(id), draft: draftOf(id) };
      unsaved.delete(id);
      if (taken.draft !== undefined) handed = undefined;
      return taken;
    },
    moved: (plan) => {
      for (const [id, text] of unsaved) unsaved.set(id, relinked(plan, text));
      if (handed?.current !== undefined) handed = { current: draftAfterMove(plan, handed.current) };
    },
  };
};
