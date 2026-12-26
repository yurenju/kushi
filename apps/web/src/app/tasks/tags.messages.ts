import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of the tags (標籤) of tasks: `#2026-12` in a title. */
export const tagsMessages = defineMessages("tags", {
  tags: {
    about: "aria-label of the list of tags to choose from, those the tasks have in their titles",
    en: "Tags",
  },
  tagOption: {
    about:
      "aria-label of a tag in that list. {tag}: the tag with its #, as “#home”; count: how many tasks with it are still to do",
    en: { one: "{tag}, {count} not done", other: "{tag}, {count} not done" },
  },
  more: {
    about: "Under that list, when more tags match than it shows. {count}: how many more",
    en: {
      one: "{count} more. Type to narrow it down.",
      other: "{count} more. Type to narrow them down.",
    },
  },
});
