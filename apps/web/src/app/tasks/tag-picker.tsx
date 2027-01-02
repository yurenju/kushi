import {
  type KeyboardEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import {
  findTags,
  hasTag,
  setTag,
  type Tag,
  tagKey,
  tagOf,
  tagsBeside,
  type Task,
  type UsedTag,
  usedTags,
  writtenTag,
} from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { PlusIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import { tagOptionId } from "./tag-list.tsx";
import { tagsMessages } from "./tags.messages.ts";
import { useTasks, useTaskStore } from "./task-store.ts";
import "../styles/task-tags.css";

/** `tags` and those of `others` that are not among them. */
const together = (tags: readonly Tag[], others: readonly Tag[]): readonly Tag[] => {
  const keys = new Set(tags.map(tagKey));
  return [...tags, ...others.filter((tag) => !keys.has(tagKey(tag)))];
};

/**
 * The tags to choose from, in the order they are in as this opens: those of
 * `task`, then the others the tasks have. One added since is first, and one
 * no task has any more stays, so that no row moves as they are checked.
 */
const useTagsInOrder = (task: Task) => {
  const { file } = useTasks();
  const used = useMemo(() => usedTags(file), [file]);
  const names = used.map(({ tag }) => tag);
  const [order, setOrder] = useState(() => together(tagsBeside(task), names));
  const open = new Map(used.map((one) => [tagKey(one.tag), one.open]));
  return {
    tags: together(order, names).map((tag): UsedTag => ({ tag, open: open.get(tagKey(tag)) ?? 0 })),
    addFirst: (tag: Tag) => setOrder((before) => together([tag], before)),
  };
};

/**
 * What the tags of `task` are changed in: a box, and under it the tags, those
 * the task has checked. A click on one, or ↑↓ and Enter, puts it on or takes
 * it off at once, and this stays open for the next. What is typed narrows
 * them, and is added when it is a tag that none has.
 */
export const TagPicker = (props: {
  readonly task: Task;
  /** Put on the box and on the list, for who opens this to give one of them the focus. */
  readonly box: RefObject<HTMLInputElement | null>;
  readonly list: RefObject<HTMLUListElement | null>;
}) => {
  const { task } = props;
  const store = useTaskStore();
  const { tags, addFirst } = useTagsInOrder(task);
  const [typed, setTyped] = useState("");
  /** The one ↑↓ are at, if any. */
  const [at, setAt] = useState<Tag>();
  const { isInputMethodKey, compositionProps } = useComposition();
  const id = useId();

  const found = findTags(tags, typed);
  const added = tagOf(typed);
  const isNew = added !== undefined && !tags.some(({ tag }) => tagKey(tag) === tagKey(added));
  const rows: readonly Tag[] = [...(isNew ? [added] : []), ...found.map(({ tag }) => tag)];
  const chosenUnasked = (): number => {
    const key = tagKey(typed.trim().replace(/^[#＃]/u, ""));
    // Nothing is, with nothing typed. Else the one typed whole, or the first
    // that has it and can be put on: only then is it another, new one.
    if (key === "") return -1;
    const whole = rows.findIndex((tag, index) => !(isNew && index === 0) && tagKey(tag) === key);
    if (whole !== -1) return whole;
    const other = rows.findIndex((tag, index) => !(isNew && index === 0) && !hasTag(task, tag));
    return Math.max(other, 0);
  };
  const chosen = at === undefined ? chosenUnasked() : rows.indexOf(at);
  const chosenId = rows[chosen] === undefined ? undefined : tagOptionId(id, chosen);
  useLayoutEffect(() => {
    if (chosenId !== undefined)
      document.getElementById(chosenId)?.scrollIntoView({ block: "nearest" });
  }, [chosenId]);

  /** Puts `tag` on the task, or takes it off. */
  const toggle = (tag: Tag) => {
    // As it is now: two may be pressed before the page is drawn anew.
    const now = store.getSnapshot().file.tasks.find((one) => one.id === task.id && !one.deleted);
    if (now === undefined) return;
    if (!store.change(task.id, { title: setTag(now.title, tag, !hasTag(now, tag)) })) return;
    if (!tags.some((one) => tagKey(one.tag) === tagKey(tag))) addFirst(tag);
    setTyped("");
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isInputMethodKey(event)) return;
    const isInList = !(event.target instanceof HTMLInputElement);
    if (event.key === "Enter" || (event.key === " " && isInList)) {
      event.preventDefault();
      const tag = rows[chosen];
      if (tag === undefined) return;
      toggle(tag);
      setAt(tag);
      return;
    }
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    // From none, ↑ goes to the last.
    const from = chosen === -1 && by === -1 ? 0 : chosen;
    setAt(rows[(from + by + rows.length) % rows.length]);
  };
  return (
    <div className="tag-picker" onKeyDown={onKeyDown}>
      <input
        ref={props.box}
        type="text"
        className="tag-search-box"
        role="combobox"
        aria-label={t(tagsMessages.findOrAdd)}
        aria-expanded={rows.length > 0}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={chosenId}
        placeholder={t(tagsMessages.findOrAdd)}
        autoComplete="off"
        data-1p-ignore
        enterKeyHint="done"
        value={typed}
        onChange={(event) => {
          setTyped(event.currentTarget.value);
          setAt(undefined);
        }}
        {...compositionProps}
      />
      <ul
        ref={props.list}
        id={id}
        role="listbox"
        aria-multiselectable
        aria-label={t(tagsMessages.tags)}
        aria-activedescendant={chosenId}
        tabIndex={-1}
        className="tag-list"
      >
        {rows.map((tag, index) => {
          const isAdded = isNew && index === 0;
          const count = isAdded ? 0 : (found[index - (isNew ? 1 : 0)]?.open ?? 0);
          return (
            <li
              key={tagKey(tag)}
              id={tagOptionId(id, index)}
              role="option"
              className="tag-option"
              aria-selected={!isAdded && hasTag(task, tag)}
              aria-label={
                isAdded ? undefined : t(tagsMessages.tagOption, { tag: writtenTag(tag), count })
              }
              data-chosen={index === chosen ? "" : undefined}
              // What has the focus keeps it, and the keyboard of a phone stays as it is.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                toggle(tag);
                // Among all the others again, it is to be seen.
                setAt(typed === "" ? undefined : tag);
              }}
            >
              {isAdded && <PlusIcon />}
              <span className="tag-option-name">
                {isAdded ? t(tagsMessages.addTag, { tag: writtenTag(tag) }) : writtenTag(tag)}
              </span>
              {!isAdded && <span className="tag-option-count">{t.number(count)}</span>}
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && typed.trim() !== "" && (
        <p className="tag-list-more" role="status">
          {t(tagsMessages.noTag)}
        </p>
      )}
    </div>
  );
};
