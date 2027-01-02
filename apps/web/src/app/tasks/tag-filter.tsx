import { type KeyboardEvent, type RefObject, useId, useMemo, useRef, useState } from "react";
import { findTags, type Tag, usedTags, writtenTag } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { CloseIcon, SearchIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import { useTagDialog } from "./tag-dialog.tsx";
import { MOST_TAGS, TagList, tagOptionId } from "./tag-list.tsx";
import { tagsMessages } from "./tags.messages.ts";
import { useTasks } from "./task-store.ts";
import "../styles/task-tags.css";

/**
 * 篩選標籤, beside the name of the task page (任務頁): opens the tags to
 * choose from, in a popover or, in the phone layout, a Bottom Sheet. Once one
 * is chosen the button is that tag, to choose another, and × after it shows
 * all tasks again.
 */
export const TagFilter = (props: {
  /** Put on the button, for who gives it the focus. */
  readonly button: RefObject<HTMLButtonElement | null>;
  readonly tag: Tag | undefined;
  readonly onChoose: (tag: Tag | undefined) => void;
}) => {
  const { tag, onChoose } = props;
  const box = useRef<HTMLInputElement>(null);
  const label = t(tagsMessages.filter);
  const { button, buttonProps, dialog } = useTagDialog({
    label,
    className: "tag-search-popover",
    box,
    focusInSheet: box,
    button: props.button,
    children: (close) => (
      <TagSearch
        box={box}
        onChoose={(chosen) => {
          // Closing gives the focus back to the button, so it comes first.
          close();
          onChoose(chosen);
        }}
      />
    ),
  });
  return (
    <div className="tag-filter" data-on={tag === undefined ? undefined : ""}>
      <button
        ref={button}
        type="button"
        className="tag-filter-button"
        aria-label={
          tag === undefined ? undefined : t(tagsMessages.changeFilter, { tag: writtenTag(tag) })
        }
        {...buttonProps}
      >
        {tag === undefined ? (
          <>
            <SearchIcon />
            {label}
          </>
        ) : (
          <span className="tag-filter-name">{writtenTag(tag)}</span>
        )}
      </button>
      {tag !== undefined && (
        <button
          type="button"
          className="tag-filter-clear"
          aria-label={t(tagsMessages.clearFilter)}
          title={t(tagsMessages.clearFilter)}
          onClick={() => {
            // This one goes.
            button.current?.focus();
            onChoose(undefined);
          }}
        >
          <CloseIcon />
        </button>
      )}
      {dialog}
    </div>
  );
};

/** The box, and under it the tags the tasks have that match: ↑↓ go through them, and Enter or a click chooses one. */
const TagSearch = (props: {
  readonly box: RefObject<HTMLInputElement | null>;
  readonly onChoose: (tag: Tag) => void;
}) => {
  const { file } = useTasks();
  const used = useMemo(() => usedTags(file), [file]);
  const [typed, setTyped] = useState("");
  const [index, setIndex] = useState(0);
  const { isInputMethodKey, compositionProps } = useComposition();
  const id = useId();
  const tags = findTags(used, typed);
  const count = Math.min(tags.length, MOST_TAGS);
  const chosen = Math.min(index, Math.max(0, count - 1));

  const onKeyDown = (event: KeyboardEvent) => {
    if (isInputMethodKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const tag = tags[chosen]?.tag;
      if (tag !== undefined) props.onChoose(tag);
      return;
    }
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    if (count > 0) setIndex((chosen + by + count) % count);
  };
  return (
    <div className="tag-search">
      <input
        ref={props.box}
        type="text"
        className="tag-search-box"
        role="combobox"
        aria-label={t(tagsMessages.search)}
        aria-expanded={count > 0}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={count > 0 ? tagOptionId(id, chosen) : undefined}
        placeholder={t(tagsMessages.search)}
        autoComplete="off"
        data-1p-ignore
        enterKeyHint="done"
        value={typed}
        onChange={(event) => {
          setTyped(event.currentTarget.value);
          setIndex(0);
        }}
        {...compositionProps}
        onKeyDown={onKeyDown}
      />
      {count > 0 ? (
        <TagList id={id} tags={tags} chosen={chosen} onChoose={({ tag }) => props.onChoose(tag)} />
      ) : (
        <p className="tag-list-more" role="status">
          {t(tagsMessages.noTag)}
        </p>
      )}
    </div>
  );
};
