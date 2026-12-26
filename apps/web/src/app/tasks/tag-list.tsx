import { type UsedTag, writtenTag } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { tagsMessages } from "./tags.messages.ts";

/** How many tags are listed at most: the ones after them take a few letters more. */
export const MOST_TAGS = 8;

/** The ID of the tag at `index` of the list `listId`, for the box it is chosen from (`aria-activedescendant`). */
export const tagOptionId = (listId: string, index: number): string => `${listId}-${index}`;

/** The first of `tags` to choose from, how many tasks are still to do beside each, and how many more there are. */
export const TagList = (props: {
  readonly id: string;
  readonly tags: readonly UsedTag[];
  readonly chosen: number;
  readonly onChoose: (tag: UsedTag) => void;
}) => {
  const { id, tags, chosen } = props;
  const more = tags.length - MOST_TAGS;
  return (
    <>
      <ul id={id} role="listbox" aria-label={t(tagsMessages.tags)} className="tag-list">
        {tags.slice(0, MOST_TAGS).map((used, index) => (
          <li
            key={used.tag}
            id={tagOptionId(id, index)}
            role="option"
            className="tag-option"
            aria-selected={index === chosen}
            aria-label={t(tagsMessages.tagOption, {
              tag: writtenTag(used.tag),
              count: used.open,
            })}
            // The box keeps the focus, and the keyboard of a phone stays.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => props.onChoose(used)}
          >
            <span className="tag-option-name">{writtenTag(used.tag)}</span>
            <span className="tag-option-count">{t.number(used.open)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="tag-list-more">{t(tagsMessages.more, { count: more })}</p>}
    </>
  );
};
